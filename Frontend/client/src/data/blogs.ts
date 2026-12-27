/**
 * ============================================================================
 * BLOG / TRAVEL GUIDE STATIC DATA (MOTOGO BENCHMARK)
 * ============================================================================
 * Local static content for travel guides, tips, and road safety.
 * Renders instantly via Next.js SSG without extra database queries.
 * ============================================================================
 */
import { BLOG_EN } from './blogs.en';

export interface BlogSection {
  heading: string;
  paragraphs: string[];
}

export interface BlogPost {
  slug: string;
  title: string;
  category: 'Kinh nghiệm phượt' | 'Mẹo thuê xe' | 'Luật giao thông';
  summary: string;
  readTime: string;
  publishedAt: string;
  coverImage: string;
  content: BlogSection[];
  recommendedModelId?: string;
  recommendedModelName?: string;
}

export const BLOG_CATEGORIES: BlogPost['category'][] = [
  'Kinh nghiệm phượt',
  'Mẹo thuê xe',
  'Luật giao thông',
];

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: 'kinh-nghiem-thue-xe-may-du-lich-khong-lo-bi-chat-chem',
    title: 'Kinh nghiệm thuê xe máy du lịch an toàn, minh bạch từ A-Z',
    category: 'Mẹo thuê xe',
    summary: 'Cách kiểm tra lốp, phanh xe, chụp ảnh hiện trạng trước khi nhận và mẹo chọn đơn vị thuê xe niêm yết giá rõ ràng.',
    readTime: '5 phút đọc',
    publishedAt: '2026-10-20',
    coverImage: '/images/hero-vietnam.jpg',
    content: [
      {
        heading: '1. Kiểm tra xe trước khi nhận',
        paragraphs: [
          'Dành vài phút kiểm tra xe ngay tại quầy sẽ giúp bạn tránh nhiều rắc rối về sau. Hãy xem lốp còn gai và đủ hơi, bóp thử phanh trước và phanh sau, bật đèn pha, đèn cos, đèn xi-nhan và đèn phanh, bấm còi và kiểm tra gương chiếu hậu.',
          'Nếu thấy điều gì bất thường như phanh nhão, lốp mòn nhiều hoặc đèn không sáng, hãy báo ngay cho nhân viên để được xử lý hoặc đổi xe khác trước khi khởi hành.',
        ],
      },
      {
        heading: '2. Chụp ảnh, quay video hiện trạng xe',
        paragraphs: [
          'Trước khi rời trạm, hãy chụp ảnh hoặc quay video quanh xe: đầu, đuôi, hai bên thân xe, mặt đồng hồ (số km) và những vết xước, trầy sẵn có. Nên có cả ảnh biển số để dễ đối chiếu.',
          'Những hình ảnh này là bằng chứng rõ ràng về tình trạng xe lúc nhận, giúp hai bên thống nhất khi trả xe và hạn chế tranh cãi về hư hỏng không phải do bạn gây ra.',
        ],
      },
      {
        heading: '3. Kiểm tra mũ bảo hiểm và phụ kiện đi kèm',
        paragraphs: [
          'Hãy chắc chắn số mũ bảo hiểm đúng với số người đi, mũ không nứt vỡ, quai cài còn chắc chắn. Nếu gói thuê có áo mưa hoặc giá đỡ điện thoại, hãy kiểm tra đủ các món này khi nhận và ghi nhận lại để trả đủ khi hoàn xe.',
        ],
      },
      {
        heading: '4. Đọc kỹ chính sách đặt cọc và đền bù',
        paragraphs: [
          'Trước khi xác nhận, hãy đọc kỹ mức cọc, thời hạn giữ xe, cách tính phí khi trả xe trễ và nguyên tắc đền bù khi xe trầy xước, hư hỏng hoặc mất phụ kiện. Một đơn vị thuê xe minh bạch sẽ niêm yết các điều khoản này rõ ràng và trả lời thẳng các câu hỏi của bạn.',
          'Nếu có điều khoản chưa hiểu, hãy hỏi lại trước khi thanh toán thay vì để đến lúc trả xe mới làm rõ.',
        ],
      },
      {
        heading: '5. Giữ biên bản bàn giao',
        paragraphs: [
          'Sau khi hai bên kiểm tra xe, hãy giữ lại một bản biên bản bàn giao (bản giấy hoặc bản điện tử) cùng hình ảnh đã chụp. Khi trả xe, đối chiếu lại với biên bản này để mọi thứ được xác nhận nhanh gọn và rõ ràng.',
        ],
      },
    ],
  },
  {
    slug: 'cung-duong-phuot-da-lat-bang-xe-may-cuc-chill',
    title: 'Top 5 cung đường săn mây Đà Lạt đẹp nhất bằng xe máy',
    category: 'Kinh nghiệm phượt',
    summary: 'Lộ trình đồi chè Cầu Đất, đèo Mimosa và mẹo chọn xe ga leo dốc an toàn, tiết kiệm xăng.',
    readTime: '7 phút đọc',
    publishedAt: '2026-10-22',
    coverImage: 'https://motogo.vn/wp-content/uploads/2023/01/thue-xe-may-da-lat-12-300x225.jpg',
    recommendedModelId: 'm0000000-0000-0000-0000-000000000002',
    recommendedModelName: 'Honda Air Blade 125cc',
    content: [
      {
        heading: '1. Đồi chè Cầu Đất',
        paragraphs: [
          'Cầu Đất là điểm săn mây quen thuộc ở ngoại ô Đà Lạt, nổi tiếng với những đồi chè xanh trải dài. Đường đi gồm nhiều đoạn quanh co và lên dốc, phong cảnh đẹp nhất vào sáng sớm khi sương còn phủ trên đồi.',
          'Hãy xuất phát thật sớm, mang áo khoác ấm và đi chậm ở các khúc cua vì mặt đường có thể ẩm ướt.',
        ],
      },
      {
        heading: '2. Đèo Mimosa',
        paragraphs: [
          'Đèo Mimosa là cung đường nhiều người chọn khi đi xuống hoặc lên Đà Lạt, hai bên có rừng thông và cây cối rậm rạp. Đây là đường đèo nên có nhiều đoạn dốc và cua liên tiếp.',
          'Khi xuống dốc, hãy dùng cả hai phanh nhẹ nhàng và giữ khoảng cách an toàn với xe phía trước. Khi lên dốc, nên chọn xe có dung tích từ 125cc trở lên để máy khỏe và ổn định hơn.',
        ],
      },
      {
        heading: '3. Langbiang',
        paragraphs: [
          'Núi Langbiang nằm ở phía bắc thành phố, là điểm ngắm cảnh quen thuộc của du khách. Đường đến chân núi khá thuận tiện, phù hợp để kết hợp thành một chuyến đi trong ngày.',
          'Nên đến vào buổi sáng khi trời quang để có tầm nhìn đẹp, và chú ý gửi xe ở bãi quy định.',
        ],
      },
      {
        heading: '4. Hồ Tuyền Lâm',
        paragraphs: [
          'Hồ Tuyền Lâm có không gian yên tĩnh với mặt hồ và rừng thông bao quanh, đường đi tương đối dễ chịu hơn so với các tuyến đèo. Đây là lựa chọn tốt nếu bạn muốn một buổi đi chậm, thư thả, hoặc muốn ngắm mây buổi sáng sớm trên mặt nước.',
        ],
      },
      {
        heading: '5. Đèo Prenn',
        paragraphs: [
          'Đèo Prenn nằm ở cửa ngõ phía nam thành phố, với đoạn dốc và nhiều khúc cua giữa rừng thông. Đường dễ có sương mù, tầm nhìn bị hạn chế vào sáng sớm hoặc chiều tối.',
          'Hãy bật đèn, giảm tốc độ, không vượt xe ở các khúc cua khuất tầm nhìn và luôn kiểm tra phanh trước khi vào đèo. Một chiếc xe ga từ 125cc trở lên sẽ giúp bạn leo dốc nhẹ nhàng hơn.',
        ],
      },
    ],
  },
  {
    slug: 'quy-dinh-bang-lai-va-an-toan-khi-thue-xe-may',
    title: 'Quy định giấy tờ CCCD, bằng lái A1/A2 khi thuê xe máy tại Việt Nam',
    category: 'Luật giao thông',
    summary: 'Những điều khách du lịch và người nước ngoài cần biết về thủ tục xác minh bằng lái và bảo hiểm xe máy.',
    readTime: '4 phút đọc',
    publishedAt: '2026-10-25',
    coverImage: 'https://motogo.vn/wp-content/uploads/2025/06/tour-xe-may-3.jpg',
    content: [
      {
        heading: '1. Giấy tờ cần mang khi nhận xe',
        paragraphs: [
          'Khi thuê xe, bạn thường cần xuất trình căn cước công dân (CCCD) hoặc hộ chiếu (đối với khách nước ngoài) cùng giấy phép lái xe phù hợp. Nên mang bản gốc để nhân viên đối chiếu và xác minh thông tin.',
        ],
      },
      {
        heading: '2. Hạng giấy phép lái xe theo loại xe',
        paragraphs: [
          'Theo Luật Trật tự, an toàn giao thông đường bộ 2024 (có hiệu lực từ ngày 01/01/2025), giấy phép lái xe hạng A1 dành cho xe mô tô có dung tích xi-lanh đến 125 cm³ hoặc xe điện có công suất động cơ đến 11 kW. Xe mô tô có dung tích trên 125 cm³ cần giấy phép lái xe hạng A.',
          'Vì vậy, hãy chọn dòng xe phù hợp với hạng bằng bạn đang có. Thông tin này chỉ mang tính hướng dẫn chung.',
        ],
      },
      {
        heading: '3. Lưu ý dành cho khách nước ngoài',
        paragraphs: [
          'Khách nước ngoài cần có giấy phép lái xe được công nhận để lái xe tại Việt Nam, chẳng hạn giấy phép lái xe quốc tế (IDP) theo Công ước Viên 1968 kèm giấy phép lái xe quốc gia, hoặc giấy phép đã được đổi theo quy định. Điều kiện cụ thể có thể khác nhau tùy quốc gia cấp.',
        ],
      },
      {
        heading: '4. Kiểm tra quy định hiện hành',
        paragraphs: [
          'Quy định có thể được điều chỉnh bởi các văn bản hướng dẫn mới, vì vậy hãy kiểm tra thông tin hiện hành từ cơ quan có thẩm quyền hoặc hỏi nhân viên trạm trước khi đặt xe. Luôn đội mũ bảo hiểm đạt chuẩn và mang theo giấy tờ xe khi tham gia giao thông.',
        ],
      },
    ],
  },
];

/** Bài viết theo ngôn ngữ đang chọn; slug và category giữ nguyên để lọc và định tuyến. */
export const localizePost = (post: BlogPost, lang: 'vi' | 'en'): BlogPost =>
  lang === 'en' ? { ...post, ...BLOG_EN[post.slug] } : post;

/** 'YYYY-MM-DD' -> 'dd/MM/yyyy' */
export function formatBlogDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
