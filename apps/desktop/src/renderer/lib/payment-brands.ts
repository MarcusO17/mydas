export interface PaymentBrand {
  id: string;
  name: string;
  category: 'bank' | 'ewallet';
  aliases: string[];
  gradient: string;
  iconUrl: string;
}

export interface CardNetwork {
  id: 'visa' | 'mastercard' | 'unionpay';
  name: string;
  iconUrl: string;
}

const iconModules = import.meta.glob('../assets/payment-icons/*.png', {
  eager: true,
  import: 'default',
}) as Record<string, string>;

function getIconUrl(fileName: string): string {
  const key = `../assets/payment-icons/${fileName}`;
  return iconModules[key] ?? '';
}

export const PAYMENT_BRANDS: PaymentBrand[] = [
  // Banks
  {
    id: 'maybank',
    name: 'Maybank',
    category: 'bank',
    aliases: ['maybank', 'mbb', 'malayan banking'],
    gradient: 'linear-gradient(135deg, #2B2610 0%, #1C1A12 55%, #141518 100%)',
    iconUrl: getIconUrl('maybank.png'),
  },
  {
    id: 'cimb',
    name: 'CIMB',
    category: 'bank',
    aliases: ['cimb', 'cimb bank', 'octo'],
    gradient: 'linear-gradient(135deg, #331317 0%, #1E1316 55%, #141518 100%)',
    iconUrl: getIconUrl('cimb.png'),
  },
  {
    id: 'public-bank',
    name: 'Public Bank',
    category: 'bank',
    aliases: ['public bank', 'pbb', 'publicbank', 'pb engage'],
    gradient: 'linear-gradient(135deg, #34161A 0%, #1F1418 55%, #141518 100%)',
    iconUrl: getIconUrl('public-bank.png'),
  },
  {
    id: 'rhb',
    name: 'RHB',
    category: 'bank',
    aliases: ['rhb', 'rhb bank'],
    gradient: 'linear-gradient(135deg, #10253A 0%, #131B26 55%, #141518 100%)',
    iconUrl: getIconUrl('rhb.png'),
  },
  {
    id: 'hong-leong',
    name: 'Hong Leong',
    category: 'bank',
    aliases: ['hong leong', 'hlb', 'hongleong'],
    gradient: 'linear-gradient(135deg, #11223B 0%, #151926 55%, #141518 100%)',
    iconUrl: getIconUrl('hong-leong.png'),
  },
  {
    id: 'ambank',
    name: 'AmBank',
    category: 'bank',
    aliases: ['ambank', 'am bank'],
    gradient: 'linear-gradient(135deg, #321817 0%, #231814 55%, #141518 100%)',
    iconUrl: getIconUrl('ambank.png'),
  },
  {
    id: 'affin',
    name: 'Affin Bank',
    category: 'bank',
    aliases: ['affin', 'affin bank', 'affinbank'],
    gradient: 'linear-gradient(135deg, #10243D 0%, #141C28 55%, #141518 100%)',
    iconUrl: getIconUrl('affin.png'),
  },
  {
    id: 'alliance',
    name: 'Alliance Bank',
    category: 'bank',
    aliases: ['alliance', 'alliance bank'],
    gradient: 'linear-gradient(135deg, #122138 0%, #151B25 55%, #141518 100%)',
    iconUrl: getIconUrl('alliance.png'),
  },
  {
    id: 'uob',
    name: 'UOB',
    category: 'bank',
    aliases: ['uob', 'united overseas'],
    gradient: 'linear-gradient(135deg, #10213A 0%, #141A26 55%, #141518 100%)',
    iconUrl: getIconUrl('uob.png'),
  },
  {
    id: 'hsbc',
    name: 'HSBC',
    category: 'bank',
    aliases: ['hsbc'],
    gradient: 'linear-gradient(135deg, #331317 0%, #1D1517 55%, #141518 100%)',
    iconUrl: getIconUrl('hsbc.png'),
  },
  {
    id: 'ocbc',
    name: 'OCBC',
    category: 'bank',
    aliases: ['ocbc'],
    gradient: 'linear-gradient(135deg, #321517 0%, #1D1618 55%, #141518 100%)',
    iconUrl: getIconUrl('ocbc.png'),
  },
  {
    id: 'standard-chartered',
    name: 'Standard Chartered',
    category: 'bank',
    aliases: ['standard chartered', 'scb', 'stanchart'],
    gradient: 'linear-gradient(135deg, #0E2936 0%, #132125 55%, #141518 100%)',
    iconUrl: getIconUrl('standard-chartered.png'),
  },
  {
    id: 'gxbank',
    name: 'GXBank',
    category: 'bank',
    aliases: ['gxbank', 'gx bank', 'gx'],
    gradient: 'linear-gradient(135deg, #1D1938 0%, #191628 55%, #141518 100%)',
    iconUrl: getIconUrl('gxbank.png'),
  },
  {
    id: 'aeon-bank',
    name: 'AEON Bank',
    category: 'bank',
    aliases: ['aeon', 'aeon bank'],
    gradient: 'linear-gradient(135deg, #2E142B 0%, #1E1420 55%, #141518 100%)',
    iconUrl: getIconUrl('aeon-bank.png'),
  },
  {
    id: 'boost-bank',
    name: 'Boost Bank',
    category: 'bank',
    aliases: ['boost bank'],
    gradient: 'linear-gradient(135deg, #34161A 0%, #1F1517 55%, #141518 100%)',
    iconUrl: getIconUrl('boost-bank.png'),
  },
  {
    id: 'ryt-bank',
    name: 'Ryt Bank',
    category: 'bank',
    aliases: ['ryt', 'ryt bank'],
    gradient: 'linear-gradient(135deg, #13243B 0%, #161A26 55%, #141518 100%)',
    iconUrl: getIconUrl('ryt-bank.png'),
  },
  {
    id: 'bank-islam',
    name: 'Bank Islam',
    category: 'bank',
    aliases: ['bank islam', 'bimb'],
    gradient: 'linear-gradient(135deg, #2F151A 0%, #1C1518 55%, #141518 100%)',
    iconUrl: getIconUrl('bank-islam.png'),
  },
  {
    id: 'bsn',
    name: 'BSN',
    category: 'bank',
    aliases: ['bsn', 'bank simpanan'],
    gradient: 'linear-gradient(135deg, #0E2B2A 0%, #131F20 55%, #141518 100%)',
    iconUrl: getIconUrl('bsn.png'),
  },
  {
    id: 'bank-rakyat',
    name: 'Bank Rakyat',
    category: 'bank',
    aliases: ['bank rakyat', 'rakyat'],
    gradient: 'linear-gradient(135deg, #10233B 0%, #181B26 55%, #141518 100%)',
    iconUrl: getIconUrl('bank-rakyat.png'),
  },
  {
    id: 'citibank',
    name: 'Citibank',
    category: 'bank',
    aliases: ['citi', 'citibank'],
    gradient: 'linear-gradient(135deg, #10223A 0%, #191826 55%, #141518 100%)',
    iconUrl: getIconUrl('citibank.png'),
  },
  {
    id: 'mbsb',
    name: 'MBSB',
    category: 'bank',
    aliases: ['mbsb'],
    gradient: 'linear-gradient(135deg, #10243C 0%, #151A25 55%, #141518 100%)',
    iconUrl: getIconUrl('mbsb.png'),
  },

  // E-Wallets
  {
    id: 'tng',
    name: "Touch 'n Go",
    category: 'ewallet',
    aliases: ['tng', 'touch n go', "touch 'n go", 'tng digital', 'tng ewallet'],
    gradient: 'linear-gradient(135deg, #102744 0%, #121D2D 55%, #141518 100%)',
    iconUrl: getIconUrl('tng.png'),
  },
  {
    id: 'mae',
    name: 'MAE',
    category: 'ewallet',
    aliases: ['mae', 'mae by maybank'],
    gradient: 'linear-gradient(135deg, #2D2710 0%, #1E1B12 55%, #141518 100%)',
    iconUrl: getIconUrl('mae.png'),
  },
  {
    id: 'grabpay',
    name: 'GrabPay',
    category: 'ewallet',
    aliases: ['grabpay', 'grab pay', 'grab'],
    gradient: 'linear-gradient(135deg, #0E2C1E 0%, #121F19 55%, #141518 100%)',
    iconUrl: getIconUrl('grabpay.png'),
  },
  {
    id: 'boost',
    name: 'Boost',
    category: 'ewallet',
    aliases: ['boost', 'boost ewallet'],
    gradient: 'linear-gradient(135deg, #341418 0%, #201518 55%, #141518 100%)',
    iconUrl: getIconUrl('boost.png'),
  },
  {
    id: 'shopeepay',
    name: 'ShopeePay',
    category: 'ewallet',
    aliases: ['shopeepay', 'shopee pay', 'spay', 'shopee'],
    gradient: 'linear-gradient(135deg, #361B12 0%, #211714 55%, #141518 100%)',
    iconUrl: getIconUrl('shopeepay.png'),
  },
  {
    id: 'setel',
    name: 'Setel',
    category: 'ewallet',
    aliases: ['setel'],
    gradient: 'linear-gradient(135deg, #0E2B2E 0%, #131F22 55%, #141518 100%)',
    iconUrl: getIconUrl('setel.png'),
  },
  {
    id: 'alipay',
    name: 'Alipay',
    category: 'ewallet',
    aliases: ['alipay', 'ali pay'],
    gradient: 'linear-gradient(135deg, #0F2640 0%, #131D2A 55%, #141518 100%)',
    iconUrl: getIconUrl('alipay.png'),
  },
  {
    id: 'wechatpay',
    name: 'WeChat Pay',
    category: 'ewallet',
    aliases: ['wechat', 'wechatpay', 'wechat pay'],
    gradient: 'linear-gradient(135deg, #0E2B1E 0%, #131F19 55%, #141518 100%)',
    iconUrl: getIconUrl('wechatpay.png'),
  },
  {
    id: 'favepay',
    name: 'FavePay',
    category: 'ewallet',
    aliases: ['favepay', 'fave pay', 'fave'],
    gradient: 'linear-gradient(135deg, #341423 0%, #20151C 55%, #141518 100%)',
    iconUrl: getIconUrl('favepay.png'),
  },
];

const CARD_NETWORKS: Array<CardNetwork & { aliases: string[] }> = [
  { id: 'visa', name: 'Visa', iconUrl: getIconUrl('visa.png'), aliases: ['visa'] },
  {
    id: 'mastercard',
    name: 'Mastercard',
    iconUrl: getIconUrl('mastercard.png'),
    aliases: ['mastercard', 'master card', 'master'],
  },
  {
    id: 'unionpay',
    name: 'UnionPay',
    iconUrl: getIconUrl('unionpay.png'),
    aliases: ['unionpay', 'union pay'],
  },
];

function matchBrandInText(raw?: string): PaymentBrand | null {
  if (!raw) return null;
  const text = raw.trim().toLowerCase();
  if (!text) return null;

  // Exact match on alias or name first.
  for (const brand of PAYMENT_BRANDS) {
    if (brand.name.toLowerCase() === text || brand.aliases.includes(text)) {
      return brand;
    }
  }
  // Substring match preferring longest alias so "boost bank" beats "boost".
  let best: { brand: PaymentBrand; len: number } | null = null;
  for (const brand of PAYMENT_BRANDS) {
    for (const alias of brand.aliases) {
      if (alias.length >= 2 && text.includes(alias)) {
        if (!best || alias.length > best.len) {
          best = { brand, len: alias.length };
        }
      }
    }
  }
  return best?.brand ?? null;
}

export function resolvePaymentBrand(institution?: string, label?: string): PaymentBrand | null {
  return matchBrandInText(institution) ?? matchBrandInText(label);
}

export function resolveCardNetwork(label?: string, institution?: string): CardNetwork | null {
  const combined = `${label ?? ''} ${institution ?? ''}`.toLowerCase();
  if (!combined.trim()) return null;
  for (const net of CARD_NETWORKS) {
    if (net.aliases.some((alias) => combined.includes(alias))) {
      return { id: net.id, name: net.name, iconUrl: net.iconUrl };
    }
  }
  return null;
}
