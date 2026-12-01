import cron from 'node-cron';
import { AppDataSource } from '../config/database';
import { User } from '../entities/User';
import { TodoItem } from '../entities/TodoItem';
import { EmailService } from './EmailService';

export class WeeklyScheduler {
  private emailService: EmailService;

  constructor() {
    this.emailService = new EmailService();
  }

  start(): void {
    // Run every Monday at 8:00 AM Rome time (Europe/Rome)
    cron.schedule('0 8 * * 1', async () => {
      console.log('[WeeklyScheduler] Running weekly task summary job...');
      await this.sendWeeklySummaries();
      console.log('[WeeklyScheduler] Weekly task summary job completed.');
    }, {
      timezone: 'Europe/Rome',
    });

    console.log('[WeeklyScheduler] Scheduled weekly task summary for Mondays at 08:00 Europe/Rome');

    // Every day at 8:00 AM Rome time: remind assignees of tasks due today or tomorrow
    cron.schedule('0 8 * * *', async () => {
      console.log('[WeeklyScheduler] Running daily due-task reminder job...');
      await this.sendDueReminders();
      console.log('[WeeklyScheduler] Daily due-task reminder job completed.');
      await this.sendDailyOpenTasksDigest();
    }, {
      timezone: 'Europe/Rome',
    });

    console.log('[WeeklyScheduler] Scheduled daily due-task reminders and open-tasks digest at 08:00 Europe/Rome');
  }

  /** Today's and tomorrow's dates as YYYY-MM-DD in Europe/Rome. */
  private romeDates(): { today: string; tomorrow: string } {
    const fmt = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
    const today = fmt(new Date());
    const [y, m, d] = today.split('-').map(Number);
    const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
    return { today, tomorrow };
  }

  /** Daily digest of all open tasks of all users, sent to a fixed address. */
  async sendDailyOpenTasksDigest(): Promise<void> {
    const recipient = process.env.DAILY_TASKS_DIGEST_EMAIL || 'primula@primulaitaly.com';
    try {
      const { today } = this.romeDates();
      const openTasks = await AppDataSource.getRepository(TodoItem)
        .createQueryBuilder('todo')
        .leftJoinAndSelect('todo.client', 'client')
        .leftJoinAndSelect('todo.company', 'company')
        .leftJoinAndSelect('todo.assigned_to_user', 'assignee')
        .where('todo.status != :status', { status: 'done' })
        .andWhere('todo.todoist_deleted_at IS NULL')
        .orderBy('todo.due_date', 'ASC', 'NULLS LAST')
        .addOrderBy('todo.priority', 'DESC')
        .getMany();

      const byUser = new Map<string, { userName: string; tasks: TodoItem[] }>();
      for (const task of openTasks) {
        const key = task.assigned_to_user_id || 'unassigned';
        const userName = task.assigned_to_user?.name || 'Unassigned';
        if (!byUser.has(key)) byUser.set(key, { userName, tasks: [] });
        byUser.get(key)!.tasks.push(task);
      }
      const groups = [...byUser.values()].sort((a, b) => a.userName.localeCompare(b.userName));

      await this.emailService.sendDailyOpenTasksDigest(recipient, groups, today);
      console.log(`[WeeklyScheduler] Daily open-tasks digest: ${openTasks.length} task(s), ${groups.length} user(s) -> ${recipient}`);
    } catch (error) {
      console.error('[WeeklyScheduler] Error in sendDailyOpenTasksDigest:', (error as Error).message);
    }
  }

  async sendDueReminders(): Promise<void> {
    try {
      const { today, tomorrow } = this.romeDates();
      const todoRepository = AppDataSource.getRepository(TodoItem);

      const dueTasks = await todoRepository
        .createQueryBuilder('todo')
        .leftJoinAndSelect('todo.client', 'client')
        .leftJoinAndSelect('todo.company', 'company')
        .leftJoinAndSelect('todo.assigned_to_user', 'assignee')
        .where('todo.status != :status', { status: 'done' })
        .andWhere('todo.todoist_deleted_at IS NULL')
        .andWhere('todo.due_date IN (:...dates)', { dates: [today, tomorrow] })
        .orderBy('todo.due_date', 'ASC')
        .addOrderBy('todo.priority', 'DESC')
        .getMany();

      // Group by assignee
      const byUser = new Map<string, { user: User; dueToday: TodoItem[]; dueTomorrow: TodoItem[] }>();
      for (const task of dueTasks) {
        const user = task.assigned_to_user;
        if (!user?.email) continue;
        if (!byUser.has(user.id)) byUser.set(user.id, { user, dueToday: [], dueTomorrow: [] });
        const entry = byUser.get(user.id)!;
        const due = String(task.due_date).slice(0, 10);
        if (due === today) entry.dueToday.push(task);
        else entry.dueTomorrow.push(task);
      }

      for (const { user, dueToday, dueTomorrow } of byUser.values()) {
        await this.emailService.sendTaskDueReminder(user.email, user.name, dueToday, dueTomorrow);
      }
      console.log(`[WeeklyScheduler] Due reminders: ${dueTasks.length} task(s), ${byUser.size} user(s)`);
    } catch (error) {
      console.error('[WeeklyScheduler] Error in sendDueReminders:', (error as Error).message);
    }
  }

  private async sendWeeklySummaries(): Promise<void> {
    try {
      const userRepository = AppDataSource.getRepository(User);
      const todoRepository = AppDataSource.getRepository(TodoItem);

      // Get all users (no disabled field exists, so fetch all)
      const users = await userRepository.find();

      const now = new Date();
      const oneWeekAgo = new Date(now);
      oneWeekAgo.setDate(now.getDate() - 7);

      // Collect summaries for team report
      const userSummaries: { userName: string; completed: any[]; pending: any[]; overdue: number }[] = [];

      for (const user of users) {
        try {
          // Get tasks completed in the past week
          const completedTasks = await todoRepository
            .createQueryBuilder('todo')
            .leftJoinAndSelect('todo.client', 'client')
            .leftJoinAndSelect('todo.company', 'company')
            .where('todo.assigned_to_user_id = :userId', { userId: user.id })
            .andWhere('todo.status = :status', { status: 'done' })
            .andWhere('todo.updated_at >= :oneWeekAgo', { oneWeekAgo: oneWeekAgo.toISOString() })
            .orderBy('todo.updated_at', 'DESC')
            .getMany();

          // Get pending tasks (not done)
          const pendingTasks = await todoRepository
            .createQueryBuilder('todo')
            .leftJoinAndSelect('todo.client', 'client')
            .leftJoinAndSelect('todo.company', 'company')
            .where('todo.assigned_to_user_id = :userId', { userId: user.id })
            .andWhere('todo.status != :status', { status: 'done' })
            .orderBy('todo.due_date', 'ASC')
            .getMany();

          const overdueCount = pendingTasks.filter(t => t.due_date && new Date(t.due_date) < now).length;

          // Collect for team summary
          if (completedTasks.length > 0 || pendingTasks.length > 0) {
            userSummaries.push({
              userName: user.name,
              completed: completedTasks,
              pending: pendingTasks,
              overdue: overdueCount,
            });
          }

          // Send individual summary
          if (completedTasks.length > 0 || pendingTasks.length > 0) {
            this.emailService.sendWeeklyTaskSummary(
              user.email,
              user.name,
              completedTasks,
              pendingTasks
            ).catch(err => console.error(`[WeeklyScheduler] Error sending summary to ${user.email}:`, err.message));
          }
        } catch (userError) {
          console.error(`[WeeklyScheduler] Error processing user ${user.email}:`, (userError as Error).message);
        }
      }

      // Send team summary to all master_admin users
      const masterAdmins = users.filter(u => u.role === 'master_admin');
      for (const admin of masterAdmins) {
        this.emailService.sendTeamWeeklySummary(
          admin.email,
          admin.name,
          userSummaries
        ).catch(err => console.error(`[WeeklyScheduler] Error sending team summary to ${admin.email}:`, err.message));
      }
    } catch (error) {
      console.error('[WeeklyScheduler] Error in sendWeeklySummaries:', (error as Error).message);
    }
  }
}
