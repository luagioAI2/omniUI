/** Mock data. No network, no persistence — this is a framework demo. */

export interface Product {
  id: string;
  name: string;
  blurb: string;
  price: number;
  points: number;
  image: string;
  category: 'digital' | 'wear' | 'photo';
}

export const PRODUCTS: Product[] = [
  {
    id: 'p1',
    name: 'Aurora 降噪耳机',
    blurb: '午夜蓝 · 40h 续航 · 空间音频',
    price: 1299,
    points: 1200,
    image: './assets/p-headphones.jpg',
    category: 'digital',
  },
  {
    id: 'p2',
    name: 'Pulse 运动手表',
    blurb: '黑铝表壳 · 森林绿表带',
    price: 1899,
    points: 1800,
    image: './assets/p-watch.jpg',
    category: 'wear',
  },
  {
    id: 'p3',
    name: 'Drift 轻量跑鞋',
    blurb: '白橘配色 · 回弹中底',
    price: 699,
    points: 650,
    image: './assets/p-sneakers.jpg',
    category: 'wear',
  },
  {
    id: 'p4',
    name: 'Vintage 随身相机',
    blurb: '银顶黑皮 · 复古旁轴',
    price: 4299,
    points: 4000,
    image: './assets/p-camera.jpg',
    category: 'photo',
  },
  {
    id: 'p5',
    name: 'Aurora 降噪耳机 Pro',
    blurb: '更强降噪 · 无线充电盒',
    price: 1699,
    points: 1600,
    image: './assets/p-headphones.jpg',
    category: 'digital',
  },
  {
    id: 'p6',
    name: 'Pulse 表带套装',
    blurb: '三色可选 · 快拆结构',
    price: 299,
    points: 280,
    image: './assets/p-watch.jpg',
    category: 'wear',
  },
  {
    id: 'p7',
    name: 'Drift 城市通勤鞋',
    blurb: '轻量织物 · 全天舒适',
    price: 549,
    points: 520,
    image: './assets/p-sneakers.jpg',
    category: 'wear',
  },
  {
    id: 'p8',
    name: 'Vintage 定焦镜头',
    blurb: '35mm f/1.8 · 手动对焦',
    price: 2199,
    points: 2100,
    image: './assets/p-camera.jpg',
    category: 'photo',
  },
];

export const CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'digital', label: '数码' },
  { id: 'wear', label: '穿搭' },
  { id: 'photo', label: '影像' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export interface AiStyle {
  id: string;
  label: string;
  image: string;
  hint: string;
}

export const AI_STYLES: AiStyle[] = [
  { id: 'aurora', label: '极光', image: './assets/ai-aurora.jpg', hint: '冷色霓虹 · 赛博天际线' },
  { id: 'ink', label: '水墨', image: './assets/ai-ink.jpg', hint: '宣纸留白 · 远山孤舟' },
  { id: 'still', label: '静物', image: './assets/p-headphones.jpg', hint: '棚拍光影 · 电商质感' },
];

export const COST_PER_IMAGE = 20;

/** App-wide state. Pages are created per push, so shared state lives here. */
export const store = {
  points: 300,
  generated: 0,
  prompt: '赛博城市上空的极光',
  style: 'aurora' as string,
  category: 'all' as CategoryId,
};
