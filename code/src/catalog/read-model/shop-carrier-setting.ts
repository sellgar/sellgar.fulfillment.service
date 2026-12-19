import type { CarrierModel } from '../carrier.model';
import type { ShopCarrierModel } from '../shop-carrier.model';

export interface ShopCarrierSetting {
  carrier: CarrierModel;
  setting: ShopCarrierModel | null;
}
