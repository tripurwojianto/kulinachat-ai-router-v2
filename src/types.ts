import { Timestamp } from 'firebase/firestore';

export interface UserProfile {
  userId: string;
  brandName: string;
  productType: string;
  targetMarket: string;
  visualStyle: string;
  updatedAt: Timestamp;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  summary: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Message {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: 'CHAT' | 'IMAGE';
  imageUrl?: string;
  expandedPrompt?: string;
  timestamp: Timestamp;
}
