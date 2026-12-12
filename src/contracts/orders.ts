export type Lesson = {
  image?: string; alt?: string; module: string; title: string; body: string; question: string; answer: string; day: number;
};

export type Course = {
  id: string; productId: string; title: string; days: number; lessons: number;
};

export type Order = {
  id: string; number: string; invoiceId: string; invoiceNumber: string; customer: string; email: string;
  product: string; total: number; currency: string; paid: number; refunded: number;
  status: 'Revoked' | 'Void' | 'Refunded' | 'Fulfilled' | 'Ready to fulfil' | 'Active' | 'Trial' | 'Expired' | 'Awaiting payment';
  course: string | null; endsAt: string | null; passed: number; attempts: number; lessons: number;
};

export type Orders = { items: Order[]; total: number };
