import type { Dict } from '../texts';

// Kinds of price shared by invoices, Prezzi clienti and offers (utils/priceTypes.tsx)
export const en: Dict = {
  'Standard retail': 'Standard retail',
  'Prezzo progetto': 'Project price',
  'Promozionale': 'Promotional',
  'Da verificare': 'To be checked',
  'Tipo di prezzo': 'Price type',
  'Tipo di prezzo della fattura': 'Price type of the whole invoice',
  'Solo prezzi da verificare': 'Only prices to be checked',
  'Come la fattura': 'As the invoice',
  'Vale per le righe senza un tipo proprio': 'Applies to the lines without their own type',
  'Vale per tutte le righe; si può cambiare riga per riga': 'Applies to all lines; it can be changed line by line',
  'Prezzi da verificare': 'Prices to be checked',
};
export const zh: Dict = {
  'Standard retail': '标准零售价',
  'Prezzo progetto': '项目价',
  'Promozionale': '促销',
  'Da verificare': '待核实',
  'Tipo di prezzo': '价格类型',
  'Tipo di prezzo della fattura': '整张发票的价格类型',
  'Solo prezzi da verificare': '仅显示待核实价格',
  'Come la fattura': '同发票',
  'Vale per le righe senza un tipo proprio': '适用于未单独设置类型的行',
  'Vale per tutte le righe; si può cambiare riga per riga': '适用于所有行，可逐行修改',
  'Prezzi da verificare': '待核实价格',
};
