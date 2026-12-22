/**
 * Written from openapi.json by npm run api-types (openapi-typescript).
 * Do not make direct changes to the file.
 */

export interface paths {
    "/answer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Answer */
        post: operations["answer_answer_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/chat/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Chat Stream */
        post: operations["chat_stream_chat_stream_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/eligibility/check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Check */
        post: operations["check_eligibility_check_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Feedback */
        post: operations["feedback_feedback_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Health
         * @description Liveness: the process answers. Never checks data, so a platform does not restart a container that is only not ready.
         */
        get: operations["health_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/next-steps": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Next Steps */
        post: operations["next_steps_next_steps_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/profile/parse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Parse */
        post: operations["parse_profile_parse_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/programmes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Programmes */
        get: operations["programmes_programmes_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/quota": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Quota */
        get: operations["quota_quota_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Ready
         * @description Readiness: 503 until the corpus and both indexes exist and, with warm-up on, the first search has run, so no
         *     traffic reaches an app that cannot answer quickly. `stage` lets the UI say what it is waiting for.
         */
        get: operations["ready_ready_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Search */
        post: operations["search_search_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** AdmissionSummary */
        AdmissionSummary: {
            /** Counts */
            counts: {
                [key: string]: number;
            };
            /**
             * Headline
             * @enum {string}
             */
            headline: "meets_checked_published_requirements" | "does_not_meet_published_requirements" | "needs_information_or_review" | "not_covered";
        };
        /** AnswerEvent */
        AnswerEvent: {
            /**
             * Answered By
             * @enum {string}
             */
            answered_by: "oneshot" | "agent";
            /** Cached */
            cached: boolean;
            /** Citations */
            citations: components["schemas"]["Citation"][];
            coverage: components["schemas"]["CoverageNote"] | null;
            /** Quoted */
            quoted: boolean;
            /** Refusal Reason */
            refusal_reason: ("gate" | "model" | "uncited" | "extractive" | "guardrail" | "redirect" | "budget" | "bad_output") | null;
            /** Refused */
            refused: boolean;
            /** Text */
            text: string;
            usage: components["schemas"]["Usage"];
            /** Used Pasted Text */
            used_pasted_text: boolean;
        };
        /** AnswerRequest */
        AnswerRequest: {
            /** Filters */
            filters?: {
                [key: string]: string[];
            } | null;
            /** Query */
            query: string;
        };
        /** AnswerResponse */
        AnswerResponse: {
            /** Answer */
            answer: string;
            /**
             * Cached
             * @default false
             */
            cached: boolean;
            /** Chunks */
            chunks: components["schemas"]["RetrievedChunk"][];
            /** Citations */
            citations: components["schemas"]["schemas__answer__Citation"][];
            coverage?: components["schemas"]["CoverageNote"] | null;
            /** Latency Ms */
            latency_ms: {
                [key: string]: number;
            };
            /** Mode */
            mode: string;
            /** Query */
            query: string;
            /** Refusal Reason */
            refusal_reason?: ("gate" | "model" | "uncited" | "extractive" | "guardrail" | "redirect") | null;
            /** Refused */
            refused: boolean;
            /** Request Id */
            request_id: string;
        };
        /** ChatRequest */
        ChatRequest: {
            /** Filters */
            filters?: {
                [key: string]: string[];
            } | null;
            /** Intake */
            intake?: ("winter" | "summer") | null;
            /**
             * Mode
             * @default auto
             * @enum {string}
             */
            mode: "oneshot" | "agent" | "auto";
            profile?: components["schemas"]["Profile-Input"] | null;
            /**
             * Profile Confirmed
             * @default false
             */
            profile_confirmed: boolean;
            /** Query */
            query: string;
            /** Starting Year */
            starting_year?: number | null;
            /** User Source */
            user_source?: string | null;
        };
        /**
         * ChatStreamEvents
         * @description Event name -> its data. Not sent as such: it names each event's type for the UI's generated client.
         */
        ChatStreamEvents: {
            answer: components["schemas"]["AnswerEvent"];
            error: components["schemas"]["ErrorEvent"];
            escalated: components["schemas"]["EscalatedEvent"];
            sources: components["schemas"]["SourcesEvent"];
            step: components["schemas"]["StepEvent"];
        };
        /** CheckRequest */
        CheckRequest: {
            /**
             * As Of
             * Format: date
             */
            as_of: string;
            /** Country */
            country: string;
            /**
             * Intake
             * @enum {string}
             */
            intake: "winter" | "summer";
            profile: components["schemas"]["Profile-Input"];
            /**
             * Profile Confirmed
             * @constant
             */
            profile_confirmed: true;
            /** Starting Year */
            starting_year: number;
            /** Targets */
            targets: string[];
        };
        /** CheckResponse */
        CheckResponse: {
            grade_estimate?: components["schemas"]["GradeConversion"] | null;
            /**
             * Notices
             * @default []
             */
            notices: string[];
            /** Request Id */
            request_id: string;
            /** Results */
            results: components["schemas"]["TargetResult"][];
        };
        /** Chunk */
        Chunk: {
            /** Chunk Id */
            chunk_id: string;
            /** Country */
            country?: string | null;
            /** Crawled At */
            crawled_at?: string | null;
            /** Doc Id */
            doc_id: string;
            /** Layer */
            layer?: string | null;
            /** Programme */
            programme?: string | null;
            /** Section Path */
            section_path: string;
            /** Source */
            source: string;
            /** Stage */
            stage?: string | null;
            /** Text */
            text: string;
            /** Title */
            title: string;
            /** Token Count */
            token_count: number;
            /** University */
            university?: string | null;
            /** Url */
            url: string;
        };
        /** Citation */
        Citation: {
            /** Chunk Id */
            chunk_id: string;
            /** Marker */
            marker: number;
            /** Section Path */
            section_path: string;
            /** Title */
            title: string;
            /** Url */
            url: string;
        };
        /**
         * CoverageNote
         * @description A refused question about an uncovered university or another country: fixed text and official links
         *     (generation.coverage).
         */
        CoverageNote: {
            /** Links */
            links: components["schemas"]["Link"][];
            /** Message */
            message: string;
            /**
             * Scope
             * @enum {string}
             */
            scope: "uncovered_university" | "other_country";
        };
        /** Criterion */
        Criterion: {
            /** Action */
            action?: string | null;
            /**
             * Category
             * @default admission
             * @enum {string}
             */
            category: "admission" | "readiness" | "finance";
            /**
             * Citations
             * @default []
             */
            citations: components["schemas"]["eligibility__rules__Citation"][];
            /** Entered */
            entered?: string | null;
            /** Label */
            label: string;
            /** Margin */
            margin?: string | null;
            /** Reason */
            reason?: string | null;
            /** Required */
            required?: string | null;
            /** Rule Id */
            rule_id: string;
            /**
             * Severity
             * @enum {string}
             */
            severity: "hard" | "soft" | "info";
            /**
             * Verdict
             * @enum {string}
             */
            verdict: "meets" | "does_not_meet" | "unknown" | "not_published" | "not_applicable";
        };
        /** ErrorEvent */
        ErrorEvent: {
            /** Detail */
            detail: string;
        };
        /** EscalatedEvent */
        EscalatedEvent: {
            /** Refusal Reason */
            refusal_reason: ("gate" | "model" | "uncited" | "extractive" | "guardrail" | "redirect" | "budget" | "bad_output") | null;
        };
        /** Feedback */
        Feedback: {
            /** Consent */
            consent: boolean;
            /** Doc Id */
            doc_id?: string | null;
            /** Note */
            note: string;
            /** Request Id */
            request_id: string;
        };
        /** FeedbackStored */
        FeedbackStored: {
            /** Kept Days */
            kept_days: number;
            /** Stored */
            stored: boolean;
        };
        /** FinanceSummary */
        FinanceSummary: {
            /** Counts */
            counts: {
                [key: string]: number;
            };
            /**
             * Headline
             * @enum {string}
             */
            headline: "funds_cover_checked_reference" | "funds_shortfall" | "needs_information_or_review" | "no_checked_items";
        };
        /**
         * FundsProof
         * @description One proof of funds for the visa, as the mission pages name the routes.
         */
        "FundsProof-Input": {
            /** Amount Eur */
            amount_eur: number | string;
            /**
             * Route
             * @enum {string}
             */
            route: "blocked_account" | "declaration_of_commitment" | "scholarship" | "education_loan" | "parental_income" | "bank_guarantee";
        };
        /**
         * FundsProof
         * @description One proof of funds for the visa, as the mission pages name the routes.
         */
        "FundsProof-Output": {
            /** Amount Eur */
            amount_eur: string;
            /**
             * Route
             * @enum {string}
             */
            route: "blocked_account" | "declaration_of_commitment" | "scholarship" | "education_loan" | "parental_income" | "bank_guarantee";
        };
        /** Gate */
        Gate: {
            /** Paper */
            paper?: string | null;
            /** Qualified */
            qualified?: boolean | null;
            /** Year */
            year?: number | null;
        };
        /**
         * Grade
         * @description Original grade with its scale. Never assume a national passing mark.
         */
        "Grade-Input": {
            /** Best */
            best: number | string;
            /** Class Rank Percentile */
            class_rank_percentile?: number | string | null;
            /** Obtained */
            obtained: number | string;
            /** Passing */
            passing: number | string;
        };
        /**
         * Grade
         * @description Original grade with its scale. Never assume a national passing mark.
         */
        "Grade-Output": {
            /** Best */
            best: string;
            /** Class Rank Percentile */
            class_rank_percentile?: string | null;
            /** Obtained */
            obtained: string;
            /** Passing */
            passing: string;
        };
        /** GradeConversion */
        GradeConversion: {
            /** Best */
            best: string;
            /**
             * Estimate
             * @default true
             */
            estimate: boolean;
            /**
             * Formula
             * @default 1 + 3 * (best - obtained) / (best - passing)
             */
            formula: string;
            /** German */
            german: string;
            /** German Rounded */
            german_rounded: string;
            /** Obtained */
            obtained: string;
            /** Passing */
            passing: string;
        };
        /**
         * Gre
         * @description GRE General. Scaled scores and percentiles are different facts: a rule
         *     asking for a percentile never reads a scaled score, and vice versa.
         */
        "Gre-Input": {
            /** Quant */
            quant?: number | string | null;
            /** Quant Percentile */
            quant_percentile?: number | string | null;
            /** Taken On */
            taken_on?: string | null;
            /** Verbal */
            verbal?: number | string | null;
            /** Verbal Percentile */
            verbal_percentile?: number | string | null;
            /** Writing */
            writing?: number | string | null;
            /** Writing Percentile */
            writing_percentile?: number | string | null;
        };
        /**
         * Gre
         * @description GRE General. Scaled scores and percentiles are different facts: a rule
         *     asking for a percentile never reads a scaled score, and vice versa.
         */
        "Gre-Output": {
            /** Quant */
            quant?: string | null;
            /** Quant Percentile */
            quant_percentile?: string | null;
            /** Taken On */
            taken_on?: string | null;
            /** Verbal */
            verbal?: string | null;
            /** Verbal Percentile */
            verbal_percentile?: string | null;
            /** Writing */
            writing?: string | null;
            /** Writing Percentile */
            writing_percentile?: string | null;
        };
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /** LanguageEvidence */
        "LanguageEvidence-Input": {
            /** Components */
            components?: {
                [key: string]: number | string;
            } | null;
            /** Grade */
            grade?: string | null;
            /** Overall */
            overall?: number | string | null;
            /** Taken On */
            taken_on?: string | null;
            /** Test */
            test: string;
        };
        /** LanguageEvidence */
        "LanguageEvidence-Output": {
            /** Components */
            components?: {
                [key: string]: string;
            } | null;
            /** Grade */
            grade?: string | null;
            /** Overall */
            overall?: string | null;
            /** Taken On */
            taken_on?: string | null;
            /** Test */
            test: string;
        };
        /** Link */
        Link: {
            /** Title */
            title: string;
            /** Url */
            url: string;
        };
        /** NextStepsRequest */
        NextStepsRequest: {
            /**
             * Gaps
             * @default {}
             */
            gaps: {
                [key: string]: string[];
            };
            /**
             * Intake
             * @enum {string}
             */
            intake: "winter" | "summer";
            /** Slugs */
            slugs: string[];
            /** Starting Year */
            starting_year: number;
        };
        /** NextStepsResponse */
        NextStepsResponse: {
            /**
             * Not Covered
             * @default []
             */
            not_covered: string[];
            /**
             * Notices
             * @default []
             */
            notices: string[];
            /** Steps */
            steps: components["schemas"]["Step"][];
        };
        /** ParseRequest */
        ParseRequest: {
            /** Text */
            text: string;
        };
        /** ParsedProfile */
        ParsedProfile: {
            /**
             * Confirmed
             * @default false
             */
            confirmed: boolean;
            draft: components["schemas"]["Profile-Output"];
            /** Dropped */
            dropped: string[];
            /** Missing */
            missing: string[];
            /** Spans */
            spans: {
                [key: string]: string;
            };
        };
        /** Profile */
        "Profile-Input": {
            /** Citizenships */
            citizenships?: string[] | null;
            /** Credit Unit */
            credit_unit?: ("ECTS" | "other") | null;
            /** Degree Completed */
            degree_completed?: boolean | null;
            /** Degree Country */
            degree_country?: string | null;
            /** Degree Title */
            degree_title?: string | null;
            /** Documents */
            documents?: string[] | null;
            /** English Instruction Share */
            english_instruction_share?: number | string | null;
            /** Funds */
            funds?: components["schemas"]["FundsProof-Input"][] | null;
            /** Funds Eur */
            funds_eur?: number | string | null;
            /** Gate */
            gate?: components["schemas"]["Gate"] | "none" | null;
            /** German Level */
            german_level?: ("A1" | "A2" | "B1" | "B2" | "C1" | "C2") | null;
            grade?: components["schemas"]["Grade-Input"] | null;
            /** Gre */
            gre?: components["schemas"]["Gre-Input"] | "none" | null;
            /** Interview Passed */
            interview_passed?: boolean | null;
            /** Language */
            language?: components["schemas"]["LanguageEvidence-Input"][] | null;
            /**
             * Schema Version
             * @default profile-v5
             * @enum {string}
             */
            schema_version: "profile-v1" | "profile-v2" | "profile-v3" | "profile-v4" | "profile-v5";
            /** School Country */
            school_country?: string | null;
            /** Subject Credits */
            subject_credits?: {
                [key: string]: number | string;
            } | null;
            /** Total Credits */
            total_credits?: number | string | null;
            /** University Assessments */
            university_assessments?: {
                [key: string]: "positive" | "negative";
            } | null;
            /** Visa Country */
            visa_country?: string | null;
        };
        /** Profile */
        "Profile-Output": {
            /** Citizenships */
            citizenships?: string[] | null;
            /** Credit Unit */
            credit_unit?: ("ECTS" | "other") | null;
            /** Degree Completed */
            degree_completed?: boolean | null;
            /** Degree Country */
            degree_country?: string | null;
            /** Degree Title */
            degree_title?: string | null;
            /** Documents */
            documents?: string[] | null;
            /** English Instruction Share */
            english_instruction_share?: string | null;
            /** Funds */
            funds?: components["schemas"]["FundsProof-Output"][] | null;
            /** Funds Eur */
            funds_eur?: string | null;
            /** Gate */
            gate?: components["schemas"]["Gate"] | "none" | null;
            /** German Level */
            german_level?: ("A1" | "A2" | "B1" | "B2" | "C1" | "C2") | null;
            grade?: components["schemas"]["Grade-Output"] | null;
            /** Gre */
            gre?: components["schemas"]["Gre-Output"] | "none" | null;
            /** Interview Passed */
            interview_passed?: boolean | null;
            /** Language */
            language?: components["schemas"]["LanguageEvidence-Output"][] | null;
            /**
             * Schema Version
             * @default profile-v5
             * @enum {string}
             */
            schema_version: "profile-v1" | "profile-v2" | "profile-v3" | "profile-v4" | "profile-v5";
            /** School Country */
            school_country?: string | null;
            /** Subject Credits */
            subject_credits?: {
                [key: string]: string;
            } | null;
            /** Total Credits */
            total_credits?: string | null;
            /** University Assessments */
            university_assessments?: {
                [key: string]: "positive" | "negative";
            } | null;
            /** Visa Country */
            visa_country?: string | null;
        };
        /** Programme */
        Programme: {
            /** Degree */
            degree: string;
            /** Intakes */
            intakes: ("winter" | "summer")[] | null;
            /** Language Of Instruction */
            language_of_instruction: string | null;
            /** Programme */
            programme: string;
            /** Rules Stale */
            rules_stale: boolean;
            /** Slug */
            slug: string;
            /** Source Doc Ids */
            source_doc_ids: string[];
            /**
             * Tier
             * @enum {string}
             */
            tier: "human" | "second_pass";
            /** University */
            university: string;
        };
        /** ProgrammesResponse */
        ProgrammesResponse: {
            /** Programmes */
            programmes: components["schemas"]["Programme"][];
        };
        /**
         * Quota
         * @description What is left of this client's written answers today, for the Ask screen.
         */
        Quota: {
            /** Left */
            left: number;
            /** Limit */
            limit: number;
            /** Retry After S */
            retry_after_s: number;
            /**
             * State
             * @enum {string}
             */
            state: "ok" | "minute" | "used_up" | "everyone" | "off";
        };
        /** Readiness */
        Readiness: {
            /** Ready */
            ready: boolean;
            /**
             * Stage
             * @enum {string}
             */
            stage: "starting" | "loading_models" | "ready" | "failed";
        };
        /** ReadinessSummary */
        ReadinessSummary: {
            /** Counts */
            counts: {
                [key: string]: number;
            };
            /**
             * Headline
             * @enum {string}
             */
            headline: "ready_on_checked_items" | "items_still_needed" | "needs_information_or_review" | "no_checked_items";
        };
        /** Report */
        Report: {
            admission: components["schemas"]["AdmissionSummary"];
            /** As Of */
            as_of?: string | null;
            /**
             * Criteria
             * @default []
             */
            criteria: components["schemas"]["Criterion"][];
            finance: components["schemas"]["FinanceSummary"];
            /** Finance Sha256 */
            finance_sha256?: string | null;
            /**
             * Headline
             * @enum {string}
             */
            headline: "meets_checked_published_requirements" | "does_not_meet_published_requirements" | "needs_information_or_review" | "not_covered";
            /** Intake */
            intake?: ("winter" | "summer") | null;
            /**
             * Notices
             * @default []
             */
            notices: string[];
            /** Profile Schema Version */
            profile_schema_version: string;
            readiness: components["schemas"]["ReadinessSummary"];
            /** Record Sha256 */
            record_sha256: string;
            /** Rules Schema Version */
            rules_schema_version: string;
            /**
             * Rules Stale
             * @default false
             */
            rules_stale: boolean;
            /** Ruleset Sha256 */
            ruleset_sha256: string;
            /**
             * Schema Version
             * @default report-v1
             */
            schema_version: string;
            /** Slug */
            slug: string;
            /** Starting Year */
            starting_year?: number | null;
            /** Tier */
            tier?: ("human" | "second_pass") | null;
        };
        /**
         * RetrievedChunk
         * @description A chunk plus its full score trace through the retrieval pipeline.
         *     Scores are None for stages the chunk didn't pass through.
         */
        RetrievedChunk: {
            /** Bm25 Score */
            bm25_score?: number | null;
            chunk: components["schemas"]["Chunk"];
            /** Dense Score */
            dense_score?: number | null;
            /** Rerank Score */
            rerank_score?: number | null;
            /** Rrf Rank */
            rrf_rank?: number | null;
            /** Rrf Score */
            rrf_score?: number | null;
        };
        /** SearchRequest */
        SearchRequest: {
            /** Filters */
            filters?: {
                [key: string]: string[];
            } | null;
            /**
             * Mode
             * @default hybrid_rerank
             * @enum {string}
             */
            mode: "vector" | "bm25" | "hybrid" | "hybrid_rerank";
            /** Query */
            query: string;
            /** Top K */
            top_k?: number | null;
        };
        /** SearchResponse */
        SearchResponse: {
            /** Latency Ms */
            latency_ms: {
                [key: string]: number;
            };
            /**
             * Mode
             * @enum {string}
             */
            mode: "vector" | "bm25" | "hybrid" | "hybrid_rerank";
            /** Query */
            query: string;
            /** Request Id */
            request_id: string;
            /** Results */
            results: components["schemas"]["RetrievedChunk"][];
        };
        /** Source */
        Source: {
            /** Doc Id */
            doc_id?: string | null;
            /** Quote */
            quote?: string | null;
            /** Url */
            url?: string | null;
        };
        /** SourceChunk */
        SourceChunk: {
            /** Chunk Id */
            chunk_id: string;
            /** Doc Id */
            doc_id: string;
            /** Rerank Score */
            rerank_score: number | null;
            /** Section Path */
            section_path: string;
            /** Title */
            title: string;
            /** Url */
            url: string;
        };
        /** SourcesEvent */
        SourcesEvent: {
            /** Chunks */
            chunks: components["schemas"]["SourceChunk"][];
        };
        /** Step */
        Step: {
            /** Date */
            date?: string | null;
            /** Date Note */
            date_note?: string | null;
            /**
             * Kind
             * @enum {string}
             */
            kind: "requirement" | "deadline" | "page";
            /** Programmes */
            programmes: string[];
            /** Sources */
            sources: components["schemas"]["Source"][];
            /**
             * Stage
             * @enum {string}
             */
            stage: "before_applying" | "visa_document" | "visa_funds" | "arrival" | "after_graduation";
            /** Title */
            title: string;
        };
        /** StepEvent */
        StepEvent: {
            /** Args */
            args: {
                [key: string]: unknown;
            };
            /** Markers */
            markers: number[];
            /** Ms */
            ms: number;
            /** N */
            n: number;
            /** Ok */
            ok: boolean;
            /** Summary */
            summary: string;
            /** Tool */
            tool: string;
        };
        /** TargetResult */
        TargetResult: {
            /** Headline */
            headline: string;
            report?: components["schemas"]["Report"] | null;
            /** Slug */
            slug: string;
            /**
             * Status
             * @enum {string}
             */
            status: "checked" | "not_covered" | "rules_stale";
        };
        /** Usage */
        Usage: {
            /** Completion Tokens */
            completion_tokens: number;
            /** Llm Calls */
            llm_calls: number;
            /** Model */
            model: string | null;
            /** Prompt Tokens */
            prompt_tokens: number;
        };
        /** ValidationError */
        ValidationError: {
            /** Context */
            ctx?: Record<string, never>;
            /** Input */
            input?: unknown;
            /** Location */
            loc: (string | number)[];
            /** Message */
            msg: string;
            /** Error Type */
            type: string;
        };
        /** Citation */
        eligibility__rules__Citation: {
            /** Doc Id */
            doc_id: string;
            /** Quote */
            quote: string;
        };
        /** Citation */
        schemas__answer__Citation: {
            /** Chunk Id */
            chunk_id: string;
            /** Marker */
            marker: number;
            /** Section Path */
            section_path: string;
            /** Title */
            title: string;
            /** Url */
            url: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    answer_answer_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnswerRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnswerResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    chat_stream_chat_stream_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChatRequest"];
            };
        };
        responses: {
            /**
             * @description Server-sent events: each is `event: <name>` plus one `data:` line of JSON. Events, in order:
             *     - `sources` (one-shot only): `{chunks: [{chunk_id, doc_id, title, section_path, url, rerank_score}]}`
             *     - `escalated` (`auto` only, before the agent runs): `{refusal_reason}`
             *     - `step` (agent only, one per tool call): the tool call and its result summary
             *     - `answer` (always last on success): `{answered_by, text, refused, refusal_reason, citations, cached,
             *       quoted, used_pasted_text, coverage, usage}`
             *     - `error` (ends the stream instead of `answer`): `{detail}`, a fixed message that never echoes the question
             *     Full contract: docs/production-layer-spec.md.
             */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                    "text/event-stream": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    check_eligibility_check_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CheckRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CheckResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    feedback_feedback_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Feedback"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeedbackStored"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    health_health_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    next_steps_next_steps_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NextStepsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NextStepsResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    parse_profile_parse_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ParseRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ParsedProfile"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    programmes_programmes_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgrammesResponse"];
                };
            };
        };
    };
    quota_quota_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Quota"];
                };
            };
        };
    };
    ready_ready_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Readiness"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Readiness"];
                };
            };
        };
    };
    search_search_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SearchRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SearchResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
}
