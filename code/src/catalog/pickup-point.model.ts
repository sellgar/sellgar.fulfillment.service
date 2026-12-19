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

import { ShopAddressProjectionModel } from '../integration/shop/shop-address-projection.model';
import { ShopProjectionModel } from '../integration/shop/shop-projection.model';

@Entity('pickup_point')
@Unique('pickup_point_uuid_shop_uq', ['uuid', 'shopUuid'])
export class PickupPointModel {
  @PrimaryColumn('uuid')
  uuid: string;

  @Column({ name: 'shop_uuid', type: 'uuid' })
  shopUuid: string;

  @ManyToOne(() => ShopProjectionModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'shop_uuid' })
  shop: ShopProjectionModel;

  @Column({ name: 'address_uuid', type: 'uuid' })
  addressUuid: string;

  @ManyToOne(() => ShopAddressProjectionModel, { onDelete: 'RESTRICT' })
  @JoinColumn([
    { name: 'address_uuid', referencedColumnName: 'uuid' },
    { name: 'shop_uuid', referencedColumnName: 'shopUuid' },
  ])
  address: ShopAddressProjectionModel;

  @Column({ type: 'text' })
  name: string;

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
