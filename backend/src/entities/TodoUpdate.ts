import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { TodoItem } from './TodoItem';
import { User } from './User';

/**
 * "Sviluppi" of a task: dated notes on how the task is going, with who wrote them.
 */
@Entity('todo_updates')
export class TodoUpdate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  todo_id: string;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'text' })
  text: string;

  @Column()
  created_by_user_id: string;

  @CreateDateColumn()
  created_at: Date;

  @ManyToOne(() => TodoItem, todo => todo.updates, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'todo_id' })
  todo: TodoItem;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'created_by_user_id' })
  created_by_user: User;
}
