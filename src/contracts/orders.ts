export type Lesson = {
  image?: string; alt?: string; resource?: string; choices?: string[]; module: string; title: string; body: string; question: string; answer: string; day: number;
};

export type Course = {
  id: string; productId: string; title: string; days: number; lessons: number;
};

export const maxOrderItems = 25;
export const maxOrderQuantity = 1000;

type OrderProgress = {
  course: string | null; endsAt: string | null; passed: number; attempts: number; lessons: number;
};

export type OrderItem = OrderProgress & {
  position: number; productId: string; product: string; courseId: string | null; trialDays: number;
  quantity: number; total: number;
  status: 'Revoked' | 'Void' | 'Refunded' | 'Fulfilled' | 'Ready to fulfil' | 'Active' | 'Trial' | 'Expired' | 'Awaiting payment';
};

export type Order = OrderProgress & {
  id: string; number: string; invoiceId: string; invoiceNumber: string; customer: string; email: string;
  product: string; total: number; currency: string; paid: number; refunded: number;
  status: OrderItem['status'] | 'Mixed';
  items: OrderItem[];
};

export type Orders = { items: Order[]; total: number };

export type DiscussionPost = {
  id: string; alias: string; bio: string; email: string; course: string; body: string; parent: string | null; createdAt: string;
};

export type Partner = {
  id: string; title: string; email: string; percent: number; days: number; active: boolean;
};
export type Commission = {
  id: string; number: string; invoiceId: string; title: string; email: string; expiresAt: string; percent: number; currency: string;
  earned: number; paid: number; balance: number; approved: boolean;
  transfers: { reference: string; amount: number; date: string }[];
};

export type CourseReport = {
  learners: number; certificates: number;
  lessons: { module: string; title: string; day: number; released: number; attempts: number; passed: number }[];
};
