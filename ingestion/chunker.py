"""Structure-aware chunker. Splits on headings first, then packs blocks into
chunks of roughly target_tokens (soft cap max_tokens plus carried overlap)
with a small word-level overlap between adjacent chunks. Fenced code blocks
are atomic: a chunk boundary never lands inside one, and overlap never takes
part of one."""

import re
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass

from core.config import ChunkingCfg
from ingestion.parser import ParsedDoc
from schemas.common import Chunk

FENCE_RE = re.compile(r"^\s*(```|~~~)")
HEADING_RE = re.compile(r"^(#{1,4})\s+(.*)")


def chunk_header(title: str, section_path: str, university: str | None = None, programme: str | None = None) -> str:
    """Whose page a chunk comes from, put in front of its text in every index and in the reranker's input (not in
    what is shown or quoted). 59% of university chunks never name their university, so without it a TUM fee and a
    Stuttgart fee look the same to BM25, the embedder and the reranker."""
    return " | ".join(x for x in (university, programme, title, section_path) if x)


def index_text(chunk: Chunk) -> str:
    """The text retrieval sees for a chunk: header, blank line, text."""
    return f"{chunk_header(chunk.title, chunk.section_path, chunk.university, chunk.programme)}\n\n{chunk.text}"


def count_tokens(text: str) -> int:
    # whitespace tokens are a fine budget proxy; we don't need exact BPE counts
    return len(text.split())


@dataclass
class Block:
    text: str
    is_code: bool = False

    @property
    def tokens(self) -> int:
        return count_tokens(self.text)


def _parse_blocks(text: str, title: str) -> list[tuple[Block, str, bool]]:
    """Returns (block, section_path, starts_major_section) in document order.
    path[level-1] holds the active heading at that level; the doc title fills
    the h1 slot until a real h1 shows up."""
    lines = text.splitlines()
    items: list[tuple[Block, str, bool]] = []
    path: list[str] = [title]
    para: list[str] = []
    i = 0

    def flush_para():
        nonlocal para
        if para:
            items.append((Block("\n".join(para)), " > ".join(path), False))
            para = []

    while i < len(lines):
        line = lines[i]
        fence = FENCE_RE.match(line)
        if fence:
            flush_para()
            marker = fence.group(1)
            code = [line]
            i += 1
            while i < len(lines):
                code.append(lines[i])
                if FENCE_RE.match(lines[i]) and FENCE_RE.match(lines[i]).group(1) == marker:
                    break
                i += 1
            items.append((Block("\n".join(code), is_code=True), " > ".join(path), False))
            i += 1
            continue
        heading = HEADING_RE.match(line)
        if heading:
            flush_para()
            level = len(heading.group(1))
            text_part = heading.group(2).strip()
            path = path[: level - 1] + [text_part] if level > 1 else [text_part]
            items.append((Block(line.strip()), " > ".join(path), level <= 2))
            i += 1
            continue
        if line.strip():
            para.append(line.rstrip())
        else:
            flush_para()
        i += 1
    flush_para()
    return items


def _overlap_blocks(blocks: list[Block], budget: int) -> list[Block]:
    """Trailing blocks (or a word-level tail of the last paragraph) worth up to
    `budget` tokens. Code blocks are only carried whole."""
    if budget <= 0:
        return []
    picked: list[Block] = []
    used = 0
    for block in reversed(blocks):
        if used + block.tokens <= budget:
            picked.insert(0, block)
            used += block.tokens
            continue
        if not block.is_code:
            remaining = budget - used
            if remaining > 0:
                tail = " ".join(block.text.split()[-remaining:])
                picked.insert(0, Block(tail))
        break
    return picked


def _split_oversized(items: list[tuple[Block, str, bool]], cfg: ChunkingCfg) -> list[tuple[Block, str, bool]]:
    """Prose blocks bigger than max_tokens get sliced at word boundaries.
    Code blocks stay whole no matter their size."""
    out = []
    for block, path, starts in items:
        if block.is_code or block.tokens <= cfg.max_tokens:
            out.append((block, path, starts))
            continue
        words = block.text.split()
        for i in range(0, len(words), cfg.target_tokens):
            out.append((Block(" ".join(words[i:i + cfg.target_tokens])), path, starts and i == 0))
    return out


def _fit_model_limit(text: str, tokens_of: Callable[[str], int], limit: int) -> list[str]:
    """The word proxy undercounts German text and tables (up to ~2.7 model tokens
    per word), so a chunk can still overflow the embedder. Halve it at a word
    boundary until the real count fits. Code chunks stay whole."""
    words = text.split()
    if tokens_of(text) <= limit or len(words) < 2 or text.lstrip().startswith(("```", "~~~")):
        return [text]
    mid = len(words) // 2
    return [
        part
        for half in (words[:mid], words[mid:])
        for part in _fit_model_limit(" ".join(half), tokens_of, limit)
    ]


def chunk_document(
    parsed: ParsedDoc,
    cfg: ChunkingCfg,
    tokens_of: Callable[[str], int] | None = None,
) -> list[Chunk]:
    """`tokens_of` is the embedder's real token counter; without it only the
    whitespace proxy applies."""
    items = _split_oversized(_parse_blocks(parsed.text, parsed.title), cfg)
    overlap_budget = int(cfg.target_tokens * cfg.overlap_ratio)

    pieces: list[tuple[str, str]] = []  # (text, section_path)
    cur: list[Block] = []
    # new words per section: a chunk that merges sections is named after the one that fills it, not the one it starts in
    share: Counter[str] = Counter()
    cur_tokens = 0
    has_new = False  # cur holds something beyond carried overlap

    def flush(carry_overlap: bool = False):
        nonlocal cur, cur_tokens, has_new, share
        if not cur or not has_new:
            return
        pieces.append(("\n\n".join(b.text for b in cur), share.most_common(1)[0][0]))
        share = Counter()
        cur = _overlap_blocks(cur, overlap_budget) if carry_overlap else []
        cur_tokens = sum(b.tokens for b in cur)
        has_new = False

    for block, path, starts_section in items:
        if starts_section and cur_tokens >= cfg.min_section_tokens:
            flush()
        if cur and cur_tokens + block.tokens > cfg.max_tokens:
            flush(carry_overlap=True)
        cur.append(block)
        cur_tokens += block.tokens
        share[path] += block.tokens
        has_new = True
    flush()

    if tokens_of:  # the header is indexed with the text, so the two together must fit the model
        meta = parsed.meta
        pieces = [
            (part, path)
            for text, path in pieces
            for head in [chunk_header(parsed.title, path, meta.get("university"), meta.get("programme")) + "\n\n"]
            for part in _fit_model_limit(text, lambda s, h=head: tokens_of(h + s), cfg.model_token_limit)
        ]

    return [
        Chunk(
            chunk_id=f"{parsed.doc_id}::{idx:03d}",
            doc_id=parsed.doc_id,
            source=parsed.source,
            title=parsed.title,
            section_path=path,
            url=parsed.url,
            text=text,
            token_count=count_tokens(text),
            **parsed.meta,
        )
        for idx, (text, path) in enumerate(pieces)
    ]
