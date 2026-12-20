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

import { ShopProjectionModel } from '../integration/shop/shop-projection.model';
import { PickupPointModel } from './pickup-point.model';

@Entity('shop_pickup_point')
@Unique('shop_pickup_point_shop_pickup_point_uq', ['shopUuid', 'pickupPointUuid'])
export class ShopPickupPointModel {
  @PrimaryColumn('uuid')
  uuid: string;

  @Column({ name: 'shop_uuid', type: 'uuid' })
  shopUuid: string;

  @ManyToOne(() => ShopProjectionModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'shop_uuid' })
  shop: ShopProjectionModel;

  @Column({ name: 'pickup_point_uuid', type: 'uuid' })
  pickupPointUuid: string;

  @ManyToOne(() => PickupPointModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pickup_point_uuid' })
  point: PickupPointModel;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ type: 'bigint' })
  version: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
