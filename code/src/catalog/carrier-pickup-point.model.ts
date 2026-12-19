import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { CarrierModel } from './carrier.model';

@Entity('carrier_pickup_point')
@Unique('carrier_pickup_point_carrier_code_uq', ['carrierUuid', 'code'])
@Unique('carrier_pickup_point_uuid_carrier_uq', ['uuid', 'carrierUuid'])
export class CarrierPickupPointModel {
  @PrimaryColumn('uuid')
  uuid: string;

  @Column({ name: 'carrier_uuid', type: 'uuid' })
  carrierUuid: string;

  @ManyToOne(() => CarrierModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'carrier_uuid' })
  carrier: CarrierModel;

  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  address: string;

  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ type: 'bigint' })
  version: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
