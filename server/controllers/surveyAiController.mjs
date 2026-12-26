import {
  generateSurveyQuestions,
  AiUnavailableError,
  AiGenerationError,
} from '../lib/aiSurveyGenerator.mjs';

const MAX_PROMPT_LENGTH = 1000;
const MAX_EXISTING_QUESTIONS = 20;
const MAX_EXISTING_LENGTH = 200;

export const generateAiSurvey = async (req, res) => {
  const { prompt, count, existingQuestions } = req.body || {};

  if (typeof prompt !== 'string' || prompt.trim().length === 0) {
    return res.status(400).json({ success: false, code: 'PROMPT_REQUIRED', message: 'Describe the survey you want to create.' });
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return res.status(400).json({ success: false, code: 'PROMPT_TOO_LONG', message: `Keep the description under ${MAX_PROMPT_LENGTH} characters.` });
  }

  let parsedCount;
  if (count !== undefined) {
    parsedCount = Number(count);
    if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 25) {
      return res.status(400).json({ success: false, code: 'INVALID_COUNT', message: 'Question count must be between 1 and 25.' });
    }
  }

  const sanitizedExisting = Array.isArray(existingQuestions)
    ? existingQuestions
        .slice(0, MAX_EXISTING_QUESTIONS)
        .map((q) => (typeof q === 'string' ? q : q?.text))
        .filter((s) => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, MAX_EXISTING_LENGTH))
    : undefined;

  try {
    const result = await generateSurveyQuestions({
      prompt: prompt.trim(),
      count: parsedCount,
      existingQuestions: sanitizedExisting,
    });
    return res.status(200).json({
      success: true,
      title: result.title,
      description: result.description,
      questions: result.questions,
    });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      return res.status(503).json({
        success: false,
        code: 'AI_UNAVAILABLE',
        message: 'AI generation is not available right now. You can still build your survey manually.',
      });
    }
    if (err instanceof AiGenerationError) {
      return res.status(502).json({
        success: false,
        code: 'AI_GENERATION_FAILED',
        message: 'The AI could not generate a survey from that prompt. Try rephrasing, or build manually.',
      });
    }
    throw err;
  }
};
