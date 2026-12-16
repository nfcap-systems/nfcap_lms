type PublishInput = { description: string; sections: { lessons: unknown[] }[] };

export const PUBLISH_CHECKS: { label: string; passes: (c: PublishInput) => boolean }[] = [
  { label: 'Add at least one section', passes: (c) => c.sections.length > 0 },
  { label: 'Add at least one lesson', passes: (c) => c.sections.some((s) => s.lessons.length > 0) },
  { label: 'Add a description', passes: (c) => c.description.trim().length > 0 },
];

export function publishBlockers(c: PublishInput): string[] {
  return PUBLISH_CHECKS.filter((check) => !check.passes(c)).map((check) => check.label);
}
