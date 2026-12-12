import { syncLater, deleteTodoEvent } from '../services/GoogleCalendar';
import { Router, Request, Response } from 'express';
import { TodoService } from '../services/TodoService';
import { S3Service } from '../services/S3Service';
import { PdfService } from '../services/PdfService';
import { ExcelService } from '../services/ExcelService';
import { EmailService } from '../services/EmailService';
import { authMiddleware } from '../middleware/auth';
import { AppDataSource } from '../config/database';
import { User } from '../entities/User';
import multer from 'multer';
import { MAX_UPLOAD_BYTES } from '../config/uploads';

const router = Router();

/** reminderAt from the app: ISO date-time → Date, anything else → null */
const parseReminder = (v: any): Date | null => {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};
const todoService = new TodoService();
const s3Service = new S3Service();
const pdfService = new PdfService();
const excelService = new ExcelService();
const emailService = new EmailService();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });

/**
 * POST /api/todos/export-pdf
 * Export filtered todos to PDF
 */
router.post('/export-pdf', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { status, clientId, companyId, assignedToUserId } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const filters: any = {};
    if (status) filters.status = status;
    if (clientId) filters.clientId = clientId;
    if (companyId) filters.companyId = companyId;
    if (assignedToUserId) filters.assignedToUserId = assignedToUserId;
    let todos = await todoService.getTodos(filters);
    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      todos = todos.filter((t: any) => t.assigned_to_user_id === userId || t.created_by_user_id === userId);
    }
    const buffer = await pdfService.generateTasksPdf(todos, { title: 'Tasks Report', generatedAt: new Date() });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=tasks-report.pdf');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * POST /api/todos/export-excel
 * Export filtered todos to Excel
 */
router.post('/export-excel', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { status, clientId, companyId, assignedToUserId } = req.body;
    const userId = (req.user as any)?.id;
    const userRole = (req.user as any)?.role;
    const filters: any = {};
    if (status) filters.status = status;
    if (clientId) filters.clientId = clientId;
    if (companyId) filters.companyId = companyId;
    if (assignedToUserId) filters.assignedToUserId = assignedToUserId;
    let todos = await todoService.getTodos(filters);
    // Permission-based filtering for non-admin users
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      todos = todos.filter((t: any) => t.assigned_to_user_id === userId || t.created_by_user_id === userId);
    }
    const buffer = excelService.generateTasksExcel(todos);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=tasks-report.xlsx');
    res.send(buffer);
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * POST /api/todos
 * Create a new todo
 */
router.post('/', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { title, description, clientId, companyId, assignedToUserId, dueDate, visitReportId, claimId, visitId, companyVisitId, priority, opportunityId, category, sourceEmailId, reminderAt, calendarId } = req.body;
    const createdByUserId = (req.user as any).id;

    if (!title || !assignedToUserId) {
      return res.status(400).json({
        success: false,
        error: 'title and assignedToUserId are required',
      });
    }

    const todo = await todoService.createTodo(
      title,
      clientId,
      companyId,
      assignedToUserId,
      createdByUserId,
      dueDate ? new Date(dueDate) : undefined,
      visitReportId,
      claimId,
      visitId,
      companyVisitId,
      priority ? parseInt(priority, 10) : undefined,
      opportunityId,
      category,
      description
    );
    if (typeof sourceEmailId === 'string' && /^[0-9a-f-]{36}$/i.test(sourceEmailId)) {
      await AppDataSource.query(`UPDATE todo_items SET source_email_id = $1 WHERE id = $2`, [sourceEmailId, todo.id]);
      (todo as any).source_email_id = sourceEmailId;
    }
    // Reminder and Google calendar (the creator's Google account holds the event)
    const rem = parseReminder(reminderAt);
    const cal = typeof calendarId === 'string' && calendarId.trim() ? calendarId.trim().slice(0, 300) : null;
    if (rem || cal) {
      await AppDataSource.query(
        `UPDATE todo_items SET reminder_at = $1, calendar_id = $2, calendar_user_id = $3 WHERE id = $4`,
        [rem, cal, cal ? createdByUserId : null, todo.id],
      );
      Object.assign(todo as any, { reminder_at: rem, calendar_id: cal, calendar_user_id: cal ? createdByUserId : null });
      if (cal) syncLater(todo.id);
    }

    // Fire-and-forget: send task assignment email
    if (assignedToUserId) {
      const userRepository = AppDataSource.getRepository(User);
      Promise.all([
        userRepository.findOne({ where: { id: assignedToUserId } }),
        userRepository.findOne({ where: { id: createdByUserId } }),
      ]).then(([assignee, creator]) => {
        if (assignee) {
          const fullTodo = todoService.getTodoById(todo.id);
          fullTodo.then(t => {
            emailService.sendTaskAssignedEmail(assignee.email, assignee.name, {
              title,
              due_date: dueDate || '',
              priority: priority ? parseInt(priority, 10) : 1,
              client_name: t?.client?.name,
              company_name: t?.company?.name,
              assigned_by: creator?.name,
            });
          }).catch(err => console.error('[Todos] Error fetching todo for email:', err.message));
        }
      }).catch(err => console.error('[Todos] Error sending assignment email:', err.message));
    }

    res.status(201).json({
      success: true,
      data: todo,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: (error as Error).message,
    });
  }
});

/**
 * GET /api/todos
 * Get all todos (admin only)
 */
router.get('/', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userRole = (req.user as any).role;
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager') {
      return res.status(403).json({
        success: false,
        error: 'Only admin/manager can view all todos',
      });
    }

    const { status, clientId, companyId, assignedToUserId, overdue, thisWeek, next7Days, priority, sortBy, category } = req.query;
    const userId = (req.user as any).id;
    const userName = (req.user as any).name || '';

    let todos = await todoService.getTodos({
      status: status as string,
      clientId: clientId as string,
      companyId: companyId as string,
      assignedToUserId: assignedToUserId as string,
      overdue: overdue === 'true',
      thisWeek: thisWeek === 'true',
      next7Days: next7Days === 'true',
      priority: priority ? parseInt(priority as string, 10) : undefined,
      sortBy: sortBy as 'due_date' | 'priority' | undefined,
      category: category as string,
    });

    // Category visibility rules (applied AFTER existing permission checks)
    const isStefano = userName.includes('Stefano') || userName.includes('Bozzarelli');
    todos = todos.filter((t: any) => {
      // 'personal' tasks: only visible to creator or assignee
      if (t.category === 'personal') {
        return String(t.created_by_user_id) === String(userId) || String(t.assigned_to_user_id) === String(userId);
      }
      // 'architectural_lines' tasks: only visible to Stefano Bozzarelli
      if (t.category === 'architectural_lines') {
        return isStefano;
      }
      // 'work' tasks: normal visibility
      return true;
    });

    res.json({
      success: true,
      data: todos,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: (error as Error).message,
    });
  }
});

/**
 * GET /api/todos/by-claim/:claimId
 * Get todos linked to a claim
 */
router.get('/by-claim/:claimId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const todos = await todoService.getTodosByClaimId(req.params.claimId);
    res.json({ success: true, data: todos });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/todos/by-company-visit/:companyVisitId
 * Get todos linked to a company visit
 */
router.get('/by-company-visit/:companyVisitId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const todos = await todoService.getTodosByCompanyVisitId(req.params.companyVisitId);
    res.json({ success: true, data: todos });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/todos/my
 * Get todos assigned to current user
 */
router.get('/my', authMiddleware, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any).id;
    const userName = (req.user as any).name || '';
    const { status, clientId, companyId, overdue, thisWeek, next7Days, category } = req.query;

    let todos = await todoService.getMyTodos(userId, {
      status: status as string,
      clientId: clientId as string,
      companyId: companyId as string,
      overdue: overdue === 'true',
      thisWeek: thisWeek === 'true',
      next7Days: next7Days === 'true',
      category: category as string,
    });

    // Category visibility rules (applied AFTER existing permission checks)
    const isStefano = userName.includes('Stefano') || userName.includes('Bozzarelli');
    todos = todos.filter((t: any) => {
      if (t.category === 'personal') {
        return String(t.created_by_user_id) === String(userId) || String(t.assigned_to_user_id) === String(userId);
      }
      if (t.category === 'architectural_lines') {
        return isStefano;
      }
      return true;
    });

    res.json({
      success: true,
      data: todos,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: (error as Error).message,
    });
  }
});

/**
 * GET /api/todos/:id
 * Get single todo
 */
router.get('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const todo = await todoService.getTodoById(id);
    if (!todo) {
      return res.status(404).json({
        success: false,
        error: 'Todo not found',
      });
    }

    // Permission check: only assigned user or admin can view
    const userId = (req.user as any).id;
    const userRole = (req.user as any).role;
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager' && String(todo.assigned_to_user_id) !== String(userId) && String(todo.created_by_user_id) !== String(userId)) {
      return res.status(403).json({
        success: false,
        error: 'Unauthorized to view this todo',
      });
    }

    res.json({
      success: true,
      data: todo,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: (error as Error).message,
    });
  }
});

/**
 * PUT /api/todos/:id
 * Update todo (status, due_date, assigned_to_user_id)
 */
router.put('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { title, description, status, dueDate, assignedToUserId, priority, category, reminderAt, calendarId } = req.body;

    const todo = await todoService.getTodoById(id);
    if (!todo) {
      return res.status(404).json({
        success: false,
        error: 'Todo not found',
      });
    }

    // Permission check: only assigned user, creator, or admin can update
    const userId = (req.user as any).id;
    const userRole = (req.user as any).role;
    if (
      userRole !== 'admin' &&
      userRole !== 'manager' &&
      userRole !== 'master_admin' &&
      String(todo.assigned_to_user_id) !== String(userId) &&
      String(todo.created_by_user_id) !== String(userId)
    ) {
      return res.status(403).json({
        success: false,
        error: 'Unauthorized to update this todo',
      });
    }

    const oldAssignedToUserId = todo.assigned_to_user_id;

    const updateData: any = {};
    if (title !== undefined) updateData.title = title;
    if (description !== undefined) updateData.description = description || null;
    // Only two states: closed ('done') or open ('todo'); anything else counts as open
    if (status) {
      updateData.status = status === 'done' ? 'done' : 'todo';
      // Remember who closed it and when; reopening clears it
      if (updateData.status === 'done' && todo.status !== 'done') {
        updateData.completed_at = new Date();
        updateData.completed_by_user_id = userId;
      } else if (updateData.status === 'todo' && todo.status === 'done') {
        updateData.completed_at = null;
        updateData.completed_by_user_id = null;
      }
    }
    if (dueDate) updateData.due_date = new Date(dueDate);
    else if (dueDate === null) updateData.due_date = null; // explicit null clears the due date
    if (assignedToUserId) updateData.assigned_to_user_id = assignedToUserId;
    if (priority) updateData.priority = parseInt(priority, 10);
    if (category) updateData.category = category;

    // Reminder: undefined = unchanged, null/'' = removed; a new time is sent again
    const prevCal = { calendar_id: (todo as any).calendar_id || null, calendar_user_id: (todo as any).calendar_user_id || null, calendar_event_id: (todo as any).calendar_event_id || null };
    if (reminderAt !== undefined) {
      const rem = parseReminder(reminderAt);
      const old = (todo as any).reminder_at ? new Date((todo as any).reminder_at).getTime() : null;
      if ((rem ? rem.getTime() : null) !== old) { updateData.reminder_at = rem; updateData.reminder_sent_at = null; }
    }
    // Calendar: undefined = unchanged, null/'' = none; the user who picks it holds the event
    if (calendarId !== undefined) {
      const cal = typeof calendarId === 'string' && calendarId.trim() ? calendarId.trim().slice(0, 300) : null;
      if (cal !== prevCal.calendar_id) {
        updateData.calendar_id = cal;
        updateData.calendar_user_id = cal ? userId : null;
      }
    }

    const updated = await todoService.updateTodo(id, updateData);
    if (prevCal.calendar_id || (updated as any)?.calendar_id) syncLater(id, prevCal);

    // Fire-and-forget: send assignment email if assignee changed
    if (assignedToUserId && String(assignedToUserId) !== String(oldAssignedToUserId)) {
      const userRepository = AppDataSource.getRepository(User);
      Promise.all([
        userRepository.findOne({ where: { id: assignedToUserId } }),
        userRepository.findOne({ where: { id: userId } }),
      ]).then(([assignee, updater]) => {
        if (assignee && updated) {
          emailService.sendTaskAssignedEmail(assignee.email, assignee.name, {
            title: updated.title,
            due_date: updated.due_date ? new Date(updated.due_date).toLocaleDateString() : '',
            priority: updated.priority || 1,
            client_name: updated.client?.name,
            company_name: updated.company?.name,
            assigned_by: updater?.name,
          });
        }
      }).catch(err => console.error('[Todos] Error sending reassignment email:', err.message));
    }

    res.json({
      success: true,
      data: updated,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: (error as Error).message,
    });
  }
});

/**
 * DELETE /api/todos/:id
 * Delete todo (creator or admin only)
 */
router.delete('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const todo = await todoService.getTodoById(id);
    if (!todo) {
      return res.status(404).json({
        success: false,
        error: 'Todo not found',
      });
    }

    // Permission check: creator, assignee, or admin can delete
    const userId = (req.user as any).id;
    const userRole = (req.user as any).role;
    if (userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager' && String(todo.created_by_user_id) !== String(userId) && String(todo.assigned_to_user_id) !== String(userId)) {
      return res.status(403).json({
        success: false,
        error: 'Unauthorized to delete this todo',
      });
    }

    await deleteTodoEvent(todo as any).catch(err => console.error('[GoogleCalendar] delete event:', err?.message || err));
    await todoService.deleteTodo(id);

    res.json({
      success: true,
      message: 'Todo deleted successfully',
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: (error as Error).message,
    });
  }
});

/**
 * POST /api/todos/:id/attachments
 * Upload attachment to a todo
 */
router.post('/:id/attachments', authMiddleware, upload.single('file'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file provided' });
    }

    const todo = await todoService.getTodoById(id);
    if (!todo) {
      return res.status(404).json({ success: false, error: 'Todo not found' });
    }

    const userId = (req.user as any).id;
    const userRole = (req.user as any).role;
    if (
      userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager' &&
      todo.assigned_to_user_id !== userId && todo.created_by_user_id !== userId
    ) {
      return res.status(403).json({ success: false, error: 'Unauthorized' });
    }

    const filename = req.file.originalname;
    const fileBuffer = req.file.buffer;
    const fileSize = req.file.size;
    const contentType = req.file.mimetype;

    const { v4: uuidv4 } = require('uuid');
    const s3Key = `todo-attachments/${uuidv4()}.${filename.split('.').pop()}`;

    const { PutObjectCommand, S3Client } = require('@aws-sdk/client-s3');
    const s3Client = new S3Client({
      region: process.env.AWS_REGION || 'eu-north-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      },
    });

    await s3Client.send(new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET || 'visit-tracker-bucket',
      Key: s3Key,
      Body: fileBuffer,
      ContentType: contentType,
    }));

    const attachment = await todoService.addAttachment(id, userId, filename, fileSize, s3Key);

    res.json({
      success: true,
      data: {
        id: attachment.id,
        filename: attachment.filename,
        file_size: attachment.file_size,
        created_at: attachment.created_at,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/todos/:id/attachments
 * List attachments for a todo
 */
router.get('/:id/attachments', authMiddleware, async (req: Request, res: Response) => {
  try {
    const attachments = await todoService.getAttachments(req.params.id);
    res.json({ success: true, data: attachments });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * GET /api/todos/:id/attachments/:attachmentId/download
 * Get presigned download URL for attachment
 */
router.get('/:id/attachments/:attachmentId/download', authMiddleware, async (req: Request, res: Response) => {
  try {
    const attachment = await todoService.getAttachment(req.params.attachmentId);
    if (!attachment) {
      return res.status(404).json({ success: false, error: 'Attachment not found' });
    }

    const downloadUrl = await s3Service.getDownloadUrl(attachment.s3_key);
    res.json({ success: true, data: { url: downloadUrl, filename: attachment.filename } });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * DELETE /api/todos/:id/attachments/:attachmentId
 * Delete attachment
 */
router.delete('/:id/attachments/:attachmentId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const todo = await todoService.getTodoById(req.params.id);
    if (!todo) {
      return res.status(404).json({ success: false, error: 'Todo not found' });
    }

    const userId = (req.user as any).id;
    const userRole = (req.user as any).role;
    if (
      userRole !== 'master_admin' && userRole !== 'admin' && userRole !== 'manager' &&
      todo.assigned_to_user_id !== userId && todo.created_by_user_id !== userId
    ) {
      return res.status(403).json({ success: false, error: 'Unauthorized' });
    }

    const attachment = await todoService.getAttachment(req.params.attachmentId);
    if (attachment) {
      await s3Service.deleteFile(attachment.s3_key);
    }
    await todoService.deleteAttachment(req.params.attachmentId);

    res.json({ success: true, message: 'Attachment deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

// ---- Sviluppi (dated updates on a task, with who wrote them) ----

const isManagerRole = (role: string) => role === 'master_admin' || role === 'admin' || role === 'manager';
const canSeeTodo = (req: Request, todo: any) => {
  const userId = String((req.user as any).id);
  return isManagerRole((req.user as any).role) ||
    String(todo.assigned_to_user_id) === userId || String(todo.created_by_user_id) === userId;
};
const isDay = (v: any) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * GET /api/todos/:id/updates
 * Sviluppi of a task, newest first
 */
router.get('/:id/updates', authMiddleware, async (req: Request, res: Response) => {
  try {
    const todo = await todoService.getTodoById(req.params.id);
    if (!todo) return res.status(404).json({ success: false, error: 'Todo not found' });
    if (!canSeeTodo(req, todo)) return res.status(403).json({ success: false, error: 'Unauthorized' });
    res.json({ success: true, data: await todoService.getUpdates(req.params.id) });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * POST /api/todos/:id/updates
 * Add a sviluppo: { date: 'YYYY-MM-DD', text }
 */
router.post('/:id/updates', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { date, text } = req.body || {};
    if (!isDay(date) || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ success: false, error: 'Date and text are required' });
    }
    const todo = await todoService.getTodoById(req.params.id);
    if (!todo) return res.status(404).json({ success: false, error: 'Todo not found' });
    if (!canSeeTodo(req, todo)) return res.status(403).json({ success: false, error: 'Unauthorized' });
    const update = await todoService.addUpdate(req.params.id, (req.user as any).id, date, text.trim());
    res.json({ success: true, data: update });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * PUT /api/todos/:id/updates/:updateId
 * Edit a sviluppo (its author or an admin/manager)
 */
router.put('/:id/updates/:updateId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { date, text } = req.body || {};
    if (!isDay(date) || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ success: false, error: 'Date and text are required' });
    }
    const update = await todoService.getUpdate(req.params.updateId);
    if (!update || update.todo_id !== req.params.id) return res.status(404).json({ success: false, error: 'Update not found' });
    if (!isManagerRole((req.user as any).role) && String(update.created_by_user_id) !== String((req.user as any).id)) {
      return res.status(403).json({ success: false, error: 'Unauthorized' });
    }
    await todoService.editUpdate(update.id, date, text.trim());
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

/**
 * DELETE /api/todos/:id/updates/:updateId
 * Delete a sviluppo (its author or an admin/manager)
 */
router.delete('/:id/updates/:updateId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const update = await todoService.getUpdate(req.params.updateId);
    if (!update || update.todo_id !== req.params.id) return res.status(404).json({ success: false, error: 'Update not found' });
    if (!isManagerRole((req.user as any).role) && String(update.created_by_user_id) !== String((req.user as any).id)) {
      return res.status(403).json({ success: false, error: 'Unauthorized' });
    }
    await todoService.deleteUpdate(update.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: (error as Error).message });
  }
});

export default router;
