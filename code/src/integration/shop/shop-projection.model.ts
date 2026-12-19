import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('shop_projection')
export class ShopProjectionModel {
  @PrimaryColumn('uuid')
  uuid: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ name: 'source_version', type: 'bigint' })
  sourceVersion: string;

  @Column({ name: 'synced_at', type: 'timestamptz' })
  syncedAt: Date;
}
