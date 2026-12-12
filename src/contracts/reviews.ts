export type ReviewAttempt = {
  id: string;
  destination: string;
  createdAt: string;
  status: 'sent' | 'failed' | 'blocked' | 'not_sent' | 'unconfirmed';
  reason: string;
};

export type ContactReviews = {
  url: string;
  email: string;
  requestKey: string;
  problem: string;
  history: ReviewAttempt[];
};
