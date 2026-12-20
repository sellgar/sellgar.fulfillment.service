import { Column, Entity, PrimaryColumn } from 'typeorm';

import { DeliveryMethodCode } from './delivery-method-code.enum';

@Entity('delivery_method')
export class DeliveryMethodModel {
  @PrimaryColumn('text')
  code: DeliveryMethodCode;

  @Column({ type: 'text' })
  name: string;
}
