import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, Unique } from 'typeorm';

import { ShopProjectionModel } from './shop-projection.model';

@Entity('shop_address_projection')
@Unique('shop_address_projection_uuid_shop_uq', ['uuid', 'shopUuid'])
export class ShopAddressProjectionModel {
  @PrimaryColumn('uuid')
  uuid: string;

  @Column({ name: 'shop_uuid', type: 'uuid' })
  shopUuid: string;

  @ManyToOne(() => ShopProjectionModel, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'shop_uuid' })
  shop: ShopProjectionModel;

  @Column({ type: 'text' })
  type: string;

  @Column({ type: 'text' })
  address: string;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'boolean' })
  present: boolean;

  @Column({ name: 'source_version', type: 'bigint' })
  sourceVersion: string;
}
