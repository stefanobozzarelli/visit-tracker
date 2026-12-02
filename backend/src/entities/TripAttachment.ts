import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Trip } from './Trip';
import { User } from './User';

/** A file attached to a trip (programme, tickets, presentations…). */
@Entity('trip_attachments')
@Index(['trip_id'])
export class TripAttachment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  trip_id: string;

  @ManyToOne(() => Trip, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: Trip;

  @Column()
  filename: string;

  @Column({ type: 'bigint', nullable: true })
  file_size: number | null;

  @Column()
  s3_key: string;

  @Column({ type: 'uuid', nullable: true })
  uploaded_by_user_id: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'uploaded_by_user_id' })
  uploaded_by_user: User | null;

  @CreateDateColumn()
  created_at: Date;
}
