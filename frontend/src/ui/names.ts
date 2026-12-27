// Names short enough for a town sign and for a list. An unknown programme keeps its slug.
export type Name = { university: string; programme: string }

const SHORT = new Map([['Saarland University', 'Saarland'], ['University of Stuttgart', 'Stuttgart']])

export const shortUniversity = (university: string) => SHORT.get(university) ?? university
export const shortProgramme = (programme: string) => programme.replace('M.Sc. ', '').replace('Artificial Intelligence', 'AI')
