import { Agent } from '@mastra/core/agent';

// Swap model/provider here only. Dev-only: Moonshot is China-based — re-raise before real learner
// data exists (docs/plans/ai-lesson-assistant-build-plan.md).
const AI_MODEL_ID = 'kimi-k2.6';

let cached: Agent | null = null;

// Built lazily so a missing key only throws where the agent is used, never on import
// (CLAUDE.local.md #4). Instructions are per-call; this base text is replaced in Step 3.
export function getLessonAssistantAgent(): Agent {
  if (cached) return cached;
  const apiKey = process.env.MOONSHOT_API_KEY;
  if (!apiKey) throw new Error('MOONSHOT_API_KEY is not set.');
  cached = new Agent({
    id: 'lesson-assistant',
    name: 'Lesson Assistant',
    instructions: 'You are a lesson assistant.',
    model: {
      providerId: 'moonshot',
      modelId: AI_MODEL_ID,
      url: 'https://api.moonshot.ai/v1',
      apiKey,
    },
  });
  return cached;
}
