export type PlanOption = {
  months: 1 | 3 | 12;
  label: string;
  amountPen: number;
};

export type ManualPaymentAccount = {
  method: 'YAPE' | 'PLIN' | 'TRANSFER';
  label: string;
  holderName: string;
  accountNumber: string;
  cci?: string;
  bankName?: string;
};

export type PaymentCatalog = {
  provider: 'manual' | 'culqi' | 'niubiz' | 'mercadopago';
  currency: 'PEN';
  plans: PlanOption[];
  methods: ManualPaymentAccount[];
};

/**
 * Interfaz agnóstica de proveedor de pagos.
 * Hoy usa transferencia/billetera manual; mañana permite integrar Culqi/Niubiz/Mercado Pago sin rehacer el modelo.
 */
export interface PaymentProvider {
  readonly name: PaymentCatalog['provider'];
  getCatalog(): PaymentCatalog;
  priceForMonths(months: number): number | null;
}

export class ManualPaymentProvider implements PaymentProvider {
  readonly name = 'manual' as const;
  private readonly catalog: PaymentCatalog;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const p1 = Number(env.PRICE_PEN_1M) || 12;
    const p3 = Number(env.PRICE_PEN_3M) || 30;
    const p12 = Number(env.PRICE_PEN_12M) || 99;
    const holder = env.PAYMENT_HOLDER_NAME || 'SaveClip SAC';

    this.catalog = {
      provider: 'manual',
      currency: 'PEN',
      plans: [
        { months: 1, label: '1 mes', amountPen: p1 },
        { months: 3, label: '3 meses', amountPen: p3 },
        { months: 12, label: '12 meses', amountPen: p12 },
      ],
      methods: [
        {
          method: 'YAPE',
          label: 'Yape',
          holderName: holder,
          accountNumber: env.YAPE_NUMBER || '999 888 777',
        },
        {
          method: 'PLIN',
          label: 'Plin',
          holderName: holder,
          accountNumber: env.PLIN_NUMBER || '999 888 777',
        },
        {
          method: 'TRANSFER',
          label: 'Transferencia bancaria',
          holderName: holder,
          bankName: env.BANK_NAME || 'BCP',
          accountNumber: env.BANK_ACCOUNT || '191-00000000-0-00',
          cci: env.BANK_CCI || '002-191-000000000000-00',
        },
      ],
    };
  }

  getCatalog(): PaymentCatalog {
    return this.catalog;
  }

  priceForMonths(months: number): number | null {
    return this.catalog.plans.find((p) => p.months === months)?.amountPen ?? null;
  }
}
