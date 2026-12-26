import prisma from '../lib/prisma.mjs';
import { isValidUuid } from '../lib/validation.ts';

const MAX_TEMPLATE_QUESTIONS = 200;

export const createTemplate = async (req, res) => {
  const { name, description, category, questions, branding, isPublic } = req.body || {};
  const userId = req.user.id;

  if (typeof name !== 'string' || !name.trim() || name.length > 200) {
    return res.status(400).json({ success: false, message: 'A valid template name is required.' });
  }
  if (!Array.isArray(questions) || questions.length === 0 || questions.length > MAX_TEMPLATE_QUESTIONS) {
    return res.status(400).json({
      success: false,
      message: `questions must be a non-empty array with at most ${MAX_TEMPLATE_QUESTIONS} items.`,
    });
  }

  const template = await prisma.surveyTemplate.create({
    data: {
      userId,
      name: name.trim(),
      description: typeof description === 'string' ? description.trim().slice(0, 1000) : null,
      category: typeof category === 'string' ? category.trim().slice(0, 100) : null,
      questions,
      branding: branding && typeof branding === 'object' ? branding : null,
      isPublic: Boolean(isPublic),
    },
  });

  return res.status(201).json({ success: true, data: template });
};

export const listTemplates = async (req, res) => {
  const userId = req.user.id;
  const { mine, category } = req.query;
  const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(req.query.limit) || 20)));

  const where = mine === 'true' ? { userId } : { OR: [{ isPublic: true }, { userId }] };
  if (typeof category === 'string' && category.trim()) {
    where.category = category.trim().slice(0, 100);
  }

  const [templates, total] = await Promise.all([
    prisma.surveyTemplate.findMany({
      where,
      orderBy: [{ usageCount: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.surveyTemplate.count({ where }),
  ]);

  return res.status(200).json({
    success: true,
    data: templates,
    pagination: { page, limit, total, hasMore: page * limit < total },
  });
};

export const getTemplate = async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid template ID.' });
  }

  const template = await prisma.surveyTemplate.findUnique({ where: { id } });
  if (!template) return res.status(404).json({ success: false, message: 'Template not found.' });

  const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
  if (!template.isPublic && template.userId !== req.user.id && !isPrivileged) {
    return res.status(403).json({ success: false, message: 'Access denied. This template is private.' });
  }

  return res.status(200).json({ success: true, data: template });
};

export const deleteTemplate = async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid template ID.' });
  }

  const template = await prisma.surveyTemplate.findUnique({ where: { id } });
  if (!template) return res.status(404).json({ success: false, message: 'Template not found.' });

  const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
  if (template.userId !== req.user.id && !isPrivileged) {
    return res.status(403).json({ success: false, message: 'Access denied. You can only delete your own templates.' });
  }

  await prisma.surveyTemplate.delete({ where: { id } });
  return res.status(200).json({ success: true, message: 'Template deleted successfully.' });
};

export const useTemplate = async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid template ID.' });
  }

  const existing = await prisma.surveyTemplate.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ success: false, message: 'Template not found.' });

  const isPrivileged = req.user?.role === 'ADMIN' || req.user?.role === 'MODERATOR';
  if (!existing.isPublic && existing.userId !== req.user.id && !isPrivileged) {
    return res.status(403).json({ success: false, message: 'Access denied. This template is private.' });
  }

  const updated = await prisma.surveyTemplate.update({
    where: { id },
    data: { usageCount: { increment: 1 } },
  });

  return res.status(200).json({ success: true, data: { questions: updated.questions } });
};
