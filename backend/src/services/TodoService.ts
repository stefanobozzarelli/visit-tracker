import { AppDataSource } from '../config/database';
import { TodoItem } from '../entities/TodoItem';
import { TodoAttachment } from '../entities/TodoAttachment';
import { TodoUpdate } from '../entities/TodoUpdate';

interface TodoFilters {
  status?: string;
  clientId?: string;
  companyId?: string;
  assignedToUserId?: string;
  overdue?: boolean;
  thisWeek?: boolean;
  next7Days?: boolean;
  priority?: number;
  sortBy?: 'due_date' | 'priority';
  category?: string;
}

export class TodoService {
  private todoRepository = AppDataSource.getRepository(TodoItem);
  private attachmentRepository = AppDataSource.getRepository(TodoAttachment);
  private updateRepository = AppDataSource.getRepository(TodoUpdate);

  async createTodo(
    title: string,
    clientId: string | undefined,
    companyId: string | undefined,
    assignedToUserId: string,
    createdByUserId: string,
    dueDate?: Date,
    visitReportId?: string,
    claimId?: string,
    visitId?: string,
    companyVisitId?: string,
    priority?: number,
    opportunityId?: string,
    category?: string,
    description?: string
  ): Promise<TodoItem> {
    const todo = this.todoRepository.create({
      title,
      description: description || null,
      client_id: clientId || null,
      company_id: companyId || null,
      assigned_to_user_id: assignedToUserId,
      created_by_user_id: createdByUserId,
      due_date: dueDate || null,
      visit_report_id: visitReportId || null,
      claim_id: claimId || null,
      visit_id: visitId || null,
      company_visit_id: companyVisitId || null,
      opportunity_id: opportunityId || null,
      status: 'todo',
      priority: priority || 1,
      category: category || 'work',
    });
    const saved = await this.todoRepository.save(todo);
    return saved;
  }

  async getTodos(filters?: TodoFilters): Promise<TodoItem[]> {
    let query = this.todoRepository
      .createQueryBuilder('todo')
      .leftJoinAndSelect('todo.assigned_to_user', 'assigned_user')
      .leftJoinAndSelect('todo.created_by_user', 'created_user')
      .leftJoinAndSelect('todo.client', 'client')
      .leftJoinAndSelect('todo.company', 'company')
      .leftJoinAndSelect('todo.attachments', 'attachments')
      .leftJoin('todo.source_email', 'source_email')
      .addSelect(['source_email.id', 'source_email.subject'])
      .leftJoin('todo.completed_by_user', 'completed_user')
      .addSelect(['completed_user.id', 'completed_user.name'])
      .leftJoinAndSelect('todo.visit_report', 'visit_report')
      // Sviluppi (only the author's id and name), for the latest one in the list and the search
      .leftJoinAndSelect('todo.updates', 'updates')
      .leftJoin('updates.created_by_user', 'update_user')
      .addSelect(['update_user.id', 'update_user.name']);

    if (filters?.status) {
      query = query.where('todo.status = :status', { status: filters.status });
    }

    if (filters?.clientId) {
      query = query.andWhere('todo.client_id = :clientId', { clientId: filters.clientId });
    }

    if (filters?.companyId) {
      query = query.andWhere('todo.company_id = :companyId', { companyId: filters.companyId });
    }

    if (filters?.assignedToUserId) {
      query = query.andWhere('todo.assigned_to_user_id = :userId', { userId: filters.assignedToUserId });
    }

    if (filters?.overdue) {
      const today = new Date().toISOString().split('T')[0];
      query = query.andWhere('todo.due_date < :today AND todo.due_date IS NOT NULL', { today });
    }

    if (filters?.thisWeek) {
      const now = new Date();
      const monday = new Date(now);
      monday.setDate(now.getDate() - now.getDay() + (now.getDay() === 0 ? -6 : 1));
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);

      const mondayStr = monday.toISOString().split('T')[0];
      const sundayStr = sunday.toISOString().split('T')[0];

      query = query.andWhere('todo.due_date BETWEEN :monday AND :sunday', { monday: mondayStr, sunday: sundayStr });
    }

    if (filters?.next7Days) {
      const today = new Date();
      const inSevenDays = new Date(today);
      inSevenDays.setDate(today.getDate() + 7);

      const todayStr = today.toISOString().split('T')[0];
      const sevenDaysStr = inSevenDays.toISOString().split('T')[0];

      query = query.andWhere('todo.due_date BETWEEN :today AND :sevenDays', { today: todayStr, sevenDays: sevenDaysStr });
    }

    if (filters?.priority) {
      query = query.andWhere('todo.priority = :priority', { priority: filters.priority });
    }

    if (filters?.category) {
      query = query.andWhere('todo.category = :category', { category: filters.category });
    }

    if (filters?.sortBy === 'priority') {
      return await query.orderBy('todo.priority', 'DESC').addOrderBy('todo.due_date', 'ASC').getMany();
    }

    return await query.orderBy('todo.due_date', 'ASC').addOrderBy('todo.priority', 'DESC').getMany();
  }

  async getMyTodos(userId: string, filters?: TodoFilters): Promise<TodoItem[]> {
    // Show TODOs assigned TO THE USER or created BY THE USER
    let query = this.todoRepository
      .createQueryBuilder('todo')
      .leftJoinAndSelect('todo.assigned_to_user', 'assigned_user')
      .leftJoinAndSelect('todo.created_by_user', 'created_user')
      .leftJoinAndSelect('todo.client', 'client')
      .leftJoinAndSelect('todo.company', 'company')
      .leftJoin('todo.source_email', 'source_email')
      .addSelect(['source_email.id', 'source_email.subject'])
      .leftJoin('todo.completed_by_user', 'completed_user')
      .addSelect(['completed_user.id', 'completed_user.name'])
      // Sviluppi (only the author's id and name), for the latest one in the list and the search
      .leftJoinAndSelect('todo.updates', 'updates')
      .leftJoin('updates.created_by_user', 'update_user')
      .addSelect(['update_user.id', 'update_user.name'])
      .where('todo.assigned_to_user_id = :userId OR todo.created_by_user_id = :userId', { userId });

    if (filters?.status) {
      query = query.andWhere('todo.status = :status', { status: filters.status });
    }

    if (filters?.clientId) {
      query = query.andWhere('todo.client_id = :clientId', { clientId: filters.clientId });
    }

    if (filters?.companyId) {
      query = query.andWhere('todo.company_id = :companyId', { companyId: filters.companyId });
    }

    if (filters?.overdue) {
      const today = new Date().toISOString().split('T')[0];
      query = query.andWhere('todo.due_date < :today AND todo.due_date IS NOT NULL', { today });
    }

    if (filters?.thisWeek) {
      const now = new Date();
      const monday = new Date(now);
      monday.setDate(now.getDate() - now.getDay() + (now.getDay() === 0 ? -6 : 1));
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);

      const mondayStr = monday.toISOString().split('T')[0];
      const sundayStr = sunday.toISOString().split('T')[0];

      query = query.andWhere('todo.due_date BETWEEN :monday AND :sunday', { monday: mondayStr, sunday: sundayStr });
    }

    if (filters?.next7Days) {
      const today = new Date();
      const inSevenDays = new Date(today);
      inSevenDays.setDate(today.getDate() + 7);

      const todayStr = today.toISOString().split('T')[0];
      const sevenDaysStr = inSevenDays.toISOString().split('T')[0];

      query = query.andWhere('todo.due_date BETWEEN :today AND :sevenDays', { today: todayStr, sevenDays: sevenDaysStr });
    }

    if (filters?.category) {
      query = query.andWhere('todo.category = :category', { category: filters.category });
    }

    return await query.orderBy('todo.due_date', 'ASC').addOrderBy('todo.created_at', 'DESC').getMany();
  }

  async getTodoById(id: string): Promise<TodoItem | null> {
    return await this.todoRepository.findOne({
      where: { id },
      relations: ['assigned_to_user', 'created_by_user', 'completed_by_user', 'client', 'company', 'visit_report', 'attachments'],
    });
  }

  async updateTodo(
    id: string,
    data: Partial<{
      title: string;
      description: string | null;
      status: 'todo' | 'in_progress' | 'done';
      due_date: Date;
      assigned_to_user_id: string;
      priority: number;
      category: string;
      completed_at: Date | null;
      completed_by_user_id: string | null;
      reminder_at: Date | null;
      reminder_sent_at: Date | null;
      calendar_id: string | null;
      calendar_user_id: string | null;
    }>
  ): Promise<TodoItem> {
    await this.todoRepository.update(id, data);
    const updated = await this.getTodoById(id);
    if (!updated) throw new Error('Todo not found');
    return updated;
  }

  async deleteTodo(id: string): Promise<void> {
    await this.todoRepository.delete(id);
  }

  async getTodosByStatus(status: 'todo' | 'in_progress' | 'done'): Promise<TodoItem[]> {
    return await this.todoRepository.find({
      where: { status },
      relations: ['assigned_to_user', 'client', 'company'],
    });
  }

  async getOverdueTodos(): Promise<TodoItem[]> {
    const today = new Date().toISOString().split('T')[0];
    return await this.todoRepository
      .createQueryBuilder('todo')
      .leftJoinAndSelect('todo.assigned_to_user', 'assigned_user')
      .leftJoinAndSelect('todo.client', 'client')
      .leftJoinAndSelect('todo.company', 'company')
      .where('todo.due_date < :today AND todo.due_date IS NOT NULL', { today })
      .orderBy('todo.due_date', 'ASC')
      .getMany();
  }

  async getTodosThisWeek(): Promise<TodoItem[]> {
    const now = new Date();
    const monday = new Date(now);
    monday.setDate(now.getDate() - now.getDay() + (now.getDay() === 0 ? -6 : 1));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    const mondayStr = monday.toISOString().split('T')[0];
    const sundayStr = sunday.toISOString().split('T')[0];

    return await this.todoRepository
      .createQueryBuilder('todo')
      .leftJoinAndSelect('todo.assigned_to_user', 'assigned_user')
      .leftJoinAndSelect('todo.client', 'client')
      .leftJoinAndSelect('todo.company', 'company')
      .where('todo.due_date BETWEEN :monday AND :sunday', { monday: mondayStr, sunday: sundayStr })
      .orderBy('todo.due_date', 'ASC')
      .getMany();
  }

  async getTodosNext7Days(): Promise<TodoItem[]> {
    const today = new Date();
    const inSevenDays = new Date(today);
    inSevenDays.setDate(today.getDate() + 7);

    const todayStr = today.toISOString().split('T')[0];
    const sevenDaysStr = inSevenDays.toISOString().split('T')[0];

    return await this.todoRepository
      .createQueryBuilder('todo')
      .leftJoinAndSelect('todo.assigned_to_user', 'assigned_user')
      .leftJoinAndSelect('todo.client', 'client')
      .leftJoinAndSelect('todo.company', 'company')
      .where('todo.due_date BETWEEN :today AND :sevenDays', { today: todayStr, sevenDays: sevenDaysStr })
      .orderBy('todo.due_date', 'ASC')
      .getMany();
  }

  async getTodosByClaimId(claimId: string): Promise<TodoItem[]> {
    return await this.todoRepository.find({
      where: { claim_id: claimId },
      relations: ['assigned_to_user', 'created_by_user', 'attachments'],
      order: { created_at: 'DESC' },
    });
  }

  async getTodosByCompanyVisitId(companyVisitId: string): Promise<TodoItem[]> {
    return await this.todoRepository.find({
      where: { company_visit_id: companyVisitId },
      relations: ['assigned_to_user', 'created_by_user', 'attachments'],
      order: { created_at: 'DESC' },
    });
  }

  // --- Attachment methods ---

  async addAttachment(todoId: string, userId: string, filename: string, fileSize: number, s3Key: string): Promise<TodoAttachment> {
    const attachment = this.attachmentRepository.create({
      todo_id: todoId,
      uploaded_by_user_id: userId,
      filename,
      file_size: fileSize,
      s3_key: s3Key,
    });
    return await this.attachmentRepository.save(attachment);
  }

  async getAttachments(todoId: string): Promise<TodoAttachment[]> {
    return await this.attachmentRepository.find({
      where: { todo_id: todoId },
      relations: ['uploaded_by_user'],
      order: { created_at: 'DESC' },
    });
  }

  async getAttachment(attachmentId: string): Promise<TodoAttachment | null> {
    return await this.attachmentRepository.findOne({
      where: { id: attachmentId },
    });
  }

  async deleteAttachment(attachmentId: string): Promise<void> {
    await this.attachmentRepository.delete(attachmentId);
  }

  // --- Sviluppi (updates) ---

  async getUpdates(todoId: string): Promise<TodoUpdate[]> {
    return await this.updateRepository
      .createQueryBuilder('u')
      .leftJoin('u.created_by_user', 'user')
      .addSelect(['user.id', 'user.name'])
      .where('u.todo_id = :todoId', { todoId })
      .orderBy('u.date', 'DESC')
      .addOrderBy('u.created_at', 'DESC')
      .getMany();
  }

  async addUpdate(todoId: string, userId: string, date: string, text: string): Promise<TodoUpdate> {
    const saved = await this.updateRepository.save(
      this.updateRepository.create({ todo_id: todoId, created_by_user_id: userId, date, text }),
    );
    return (await this.updateRepository
      .createQueryBuilder('u')
      .leftJoin('u.created_by_user', 'user')
      .addSelect(['user.id', 'user.name'])
      .where('u.id = :id', { id: saved.id })
      .getOne()) as TodoUpdate;
  }

  async getUpdate(updateId: string): Promise<TodoUpdate | null> {
    return await this.updateRepository.findOne({ where: { id: updateId } });
  }

  async editUpdate(updateId: string, date: string, text: string): Promise<void> {
    await this.updateRepository.update(updateId, { date, text });
  }

  async deleteUpdate(updateId: string): Promise<void> {
    await this.updateRepository.delete(updateId);
  }
}
