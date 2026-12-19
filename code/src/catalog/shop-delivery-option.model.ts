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
import { DeliveryMethodModel } from './delivery-method.model';

@Entity('shop_delivery_option')
@Unique('shop_delivery_option_shop_method_uq', ['shopUuid', 'methodCode'])
export class ShopDeliveryOptionModel {
  @PrimaryColumn('uuid')
  uuid: string;

  @Column({ name: 'shop_uuid', type: 'uuid' })
  shopUuid: string;

  @ManyToOne(() => ShopProjectionModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'shop_uuid' })
  shop: ShopProjectionModel;

  @Column({ name: 'method_code', type: 'text' })
  methodCode: 'pickup' | 'shipping';

  @ManyToOne(() => DeliveryMethodModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'method_code', referencedColumnName: 'code' })
  method: DeliveryMethodModel;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ name: 'sort_order', type: 'integer' })
  sortOrder: number;

  @Column({ type: 'bigint' })
  version: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
