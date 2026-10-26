/**
 * ============================================================================
 * BLOG / TRAVEL GUIDE STATIC DATA (MOTOGO BENCHMARK)
 * ============================================================================
 * Local static content for travel guides, tips, and road safety.
 * Renders instantly via Next.js SSG without extra database queries.
 * ============================================================================
 */
export interface BlogPost {
  slug: string;
  title: string;
  category: 'Kinh nghiệm phượt' | 'Mẹo thuê xe' | 'Luật giao thông';
  summary: string;
  readTime: string;
  publishedAt: string;
  recommendedModelId?: string;
  recommendedModelName?: string;
}

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: 'kinh-nghiem-thue-xe-may-du-lich-khong-lo-bi-chat-chem',
    title: 'Kinh nghiệm thuê xe máy du lịch an toàn, minh bạch từ A-Z',
    category: 'Mẹo thuê xe',
    summary: 'Cách kiểm tra lốp, phanh xe, chụp ảnh hiện trạng trước khi nhận và mẹo chọn đơn vị thuê xe niêm yết giá rõ ràng.',
    readTime: '5 phút đọc',
    publishedAt: '2026-10-20',
  },
  {
    slug: 'cung-duong-phuot-da-lat-bang-xe-may-cuc-chill',
    title: 'Top 5 cung đường săn mây Đà Lạt đẹp nhất bằng xe máy',
    category: 'Kinh nghiệm phượt',
    summary: 'Lộ trình đồi chè Cầu Đất, đèo Mimosa và mẹo chọn xe ga leo dốc an toàn, tiết kiệm xăng.',
    readTime: '7 phút đọc',
    publishedAt: '2026-10-22',
    recommendedModelName: 'Honda Air Blade 160cc',
  },
  {
    slug: 'quy-dinh-bang-lai-va-an-toan-khi-thue-xe-may',
    title: 'Quy định giấy tờ CCCD, bằng lái A1/A2 khi thuê xe máy tại Việt Nam',
    category: 'Luật giao thông',
    summary: 'Những điều khách du lịch và người nước ngoài cần biết về thủ tục xác minh bằng lái và bảo hiểm xe máy.',
    readTime: '4 phút đọc',
    publishedAt: '2026-10-25',
  },
];
