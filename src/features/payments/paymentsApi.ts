import { createHttpClient } from '@/core/api/httpClient';

export type PlanOption = {
  months: 1 | 3 | 12;
  label: string;
  amountPen: number;
};

export type ManualMethod = {
  method: 'YAPE' | 'PLIN' | 'TRANSFER';
  label: string;
  holderName: string;
  accountNumber: string;
  cci?: string;
  bankName?: string;
};

export type PaymentCatalog = {
  provider: string;
  currency: 'PEN';
  plans: PlanOption[];
  methods: ManualMethod[];
};

export type PaymentRequestItem = {
  id: string;
  planMonths: number;
  amountPen: number;
  method: 'YAPE' | 'PLIN' | 'TRANSFER';
  operationNumber: string;
  referenceCode: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectReason: string | null;
  createdAt: string;
};

export async function fetchPaymentCatalog(): Promise<PaymentCatalog> {
  const { data } = await createHttpClient().get('/v1/payments/config');
  return data;
}

export async function fetchMyPaymentRequests(): Promise<PaymentRequestItem[]> {
  const { data } = await createHttpClient().get('/v1/payments/requests/mine');
  return data.requests ?? [];
}

export async function submitManualPaymentRequest(input: {
  planMonths: 1 | 3 | 12;
  method: 'YAPE' | 'PLIN' | 'TRANSFER';
  operationNumber: string;
  referenceCode: string;
  receiptBase64: string;
}): Promise<PaymentRequestItem> {
  const { data } = await createHttpClient().post('/v1/payments/requests', input);
  return data;
}
