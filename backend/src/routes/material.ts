import { Router, Response } from 'express';
import { asyncHandler } from '@/middleware/errorHandler';
import { AuthenticatedRequest } from '@/middleware/auth';
import {
  clampPagination,
  materialValidation,
  paginationValidation,
} from '@/middleware/requestValidator';
import { MaterialService } from '@/services/supabaseService';
import { encodeInlineCompressed, decodeInlineCompressed } from '@/services/materialReplicaService';
import { logger } from '@/shared/utils/logger';

const router = Router();

function requireUserId(req: AuthenticatedRequest, res: Response): string | null {
  const userId = req.user?.id?.trim();
  if (!userId) {
    res.status(401).json({
      error: 'Sign in required',
      message: 'Please sign in to continue.'
    });
    return null;
  }
  return userId;
}

/**
 * @route   POST /api/material
 * @desc    Upload a new material
 * @access  Private
 */
router.post('/', materialValidation.uploadMaterial, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const { title, description, content, mimeType } = req.body;

  try {

    const compressedContent = await encodeInlineCompressed(content);
    const materialData = {
      title,
      description,
      content: compressedContent,
      mime_type: mimeType,
      user_id: userId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const material = await MaterialService.create(materialData);

    logger.info('[material] Compressed material created', {
      materialId: material.id,
      userId,
      uncompressedLength: typeof content === 'string' ? content.length : 0,
      compressedLength: compressedContent.length,
    });

    res.status(201).json({
      message: 'Material saved successfully',
      material: {
        id: material.id,
        title: material.title,
        description: material.description,
        mimeType: material.mime_type,
        createdAt: material.created_at,
        updatedAt: material.updated_at
      }
    });

  } catch (error: any) {
    logger.error('[material] Material upload error', {
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Material upload failed',
      message: 'We could not save that study material right now. Please try again.'
    });
  }
}));

/**
 * @route   GET /api/material
 * @desc    Get user's materials
 * @access  Private
 */
router.get('/', paginationValidation, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const { page, limit } = clampPagination(req.query.page, req.query.limit);

  try {
    const { data: materials, total } = await MaterialService.findByUserId(userId, page, limit);

    res.json({
      message: 'Materials retrieved successfully',
      materials: materials.map(material => ({
        id: material.id,
        title: material.title,
        description: material.description,
        mimeType: material.mime_type,
        createdAt: material.created_at,
        updatedAt: material.updated_at
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });

  } catch (error: any) {
    logger.error('[material] Get materials error', {
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Could not load materials',
      message: 'We could not load your study materials right now. Please try again.'
    });
  }
}));

/**
 * @route   GET /api/material/:id
 * @desc    Get material details
 * @access  Private
 */
router.get('/:id', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const { id } = req.params;

  try {
    const material = await MaterialService.findByIdForUser(id!, userId);
    
    if (!material) {
      res.status(404).json({
        error: 'Material not found',
        message: 'We could not find that study material.'
      });
      return;
    }

    const decompressedContent = await decodeInlineCompressed(material.content);

    res.json({
      message: 'Material retrieved successfully',
      material: {
        id: material.id,
        title: material.title,
        description: material.description,
        content: decompressedContent,
        mimeType: material.mime_type,
        createdAt: material.created_at,
        updatedAt: material.updated_at
      }
    });

  } catch (error: any) {
    logger.error('[material] Get material error', {
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Could not load material',
      message: 'We could not open that study material right now. Please try again.'
    });
  }
}));

/**
 * @route   DELETE /api/material/:id
 * @desc    Delete a material
 * @access  Private
 */
router.delete('/:id', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const { id } = req.params;

  if (!id) {
    res.status(400).json({
      error: 'Missing material',
      message: 'Please choose a study material to remove.'
    });
    return;
  }

  try {
    const deleted = await MaterialService.deleteForUser(id, userId);
    if (!deleted) {
      res.status(404).json({
        error: 'Material not found',
        message: 'We could not find that study material.'
      });
      return;
    }

    res.json({
      message: 'Material deleted successfully'
    });

  } catch (error: any) {
    logger.error('[material] Material deletion error', {
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Could not delete material',
      message: 'We could not remove that study material right now. Please try again.'
    });
  }
}));

export default router;

