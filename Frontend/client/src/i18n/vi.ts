import { accountVi } from './dictionaries/account';
import { commonVi } from './dictionaries/common';
import { publicVi } from './dictionaries/public';

export const vi = {
  common: commonVi,
  public: publicVi,
  account: accountVi,
};

export type Dictionary = typeof vi;
