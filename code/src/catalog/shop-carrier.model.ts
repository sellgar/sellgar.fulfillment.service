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
import { CarrierModel } from './carrier.model';

@Entity('shop_carrier')
@Unique('shop_carrier_shop_carrier_uq', ['shopUuid', 'carrierUuid'])
export class ShopCarrierModel {
  @PrimaryColumn('uuid')
  uuid: string;

  @Column({ name: 'shop_uuid', type: 'uuid' })
  shopUuid: string;

  @ManyToOne(() => ShopProjectionModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'shop_uuid' })
  shop: ShopProjectionModel;

  @Column({ name: 'carrier_uuid', type: 'uuid' })
  carrierUuid: string;

  @ManyToOne(() => CarrierModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'carrier_uuid' })
  carrier: CarrierModel;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ type: 'bigint' })
  version: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
