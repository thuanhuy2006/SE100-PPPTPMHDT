'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { fetchBranches, Branch } from '@/services/api';
import { BLOG_POSTS } from '@/data/blogs';

export default function HomePage() {
  const router = useRouter();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [pickupBranch, setPickupBranch] = useState<string>('');
  const [returnBranch, setReturnBranch] = useState<string>('');
  
  // Default: tomorrow morning 08:00 to 3 days later 18:00
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);

  const returnDay = new Date(tomorrow);
  returnDay.setDate(returnDay.getDate() + 3);
  returnDay.setHours(18, 0, 0, 0);

  const [pickupAt, setPickupAt] = useState<string>(tomorrow.toISOString().slice(0, 16));
  const [returnAt, setReturnAt] = useState<string>(returnDay.toISOString().slice(0, 16));
  const [dateError, setDateError] = useState<string>('');

  const minPickupDate = new Date(Date.now() + 60 * 60 * 1000);
  const minPickup = new Date(minPickupDate.getTime() - minPickupDate.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  useEffect(() => {
    fetchBranches()
      .then((data) => {
        if (data && data.length > 0) {
          setBranches(data);
          setPickupBranch(data[0].branch_id);
          setReturnBranch(data[0].branch_id);
        }
      })
      .catch((err) => {
        console.warn('Cannot fetch branches directly, using default seeds:', err);
        const fallbackBranches: Branch[] = [
          {
            branch_id: 'b0000000-0000-0000-0000-000000000001',
            branch_name: 'Chi nhánh Bến Thành - Quận 1 (TP.HCM)',
            address: '120 Lê Lợi, Phường Bến Thành, Quận 1',
            max_capacity: 30,
            status: 'ACTIVE',
          },
          {
            branch_id: 'b0000000-0000-0000-0000-000000000002',
            branch_name: 'Chi nhánh Cầu Giấy (Hà Nội)',
            address: '86 Xuân Thủy, Cầu Giấy',
            max_capacity: 25,
            status: 'ACTIVE',
          },
          {
            branch_id: 'b0000000-0000-0000-0000-000000000003',
            branch_name: 'Chi nhánh Hải Châu (Đà Nẵng)',
            address: '45 Nguyễn Văn Linh, Hải Châu',
            max_capacity: 20,
            status: 'ACTIVE',
          },
        ];
        setBranches(fallbackBranches);
        setPickupBranch(fallbackBranches[0].branch_id);
        setReturnBranch(fallbackBranches[0].branch_id);
      });
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const pDate = new Date(pickupAt);
    const rDate = new Date(returnAt);
    const now = new Date();

    if (pDate.getTime() < now.getTime()) {
      setDateError('Thời gian nhận xe không thể ở trong quá khứ!');
      return;
    }
    if (pDate.getTime() < now.getTime() + 55 * 60 * 1000) {
      setDateError('Đặt xe trực tuyến cần đặt trước tối thiểu 1 tiếng để trạm chuẩn bị xe!');
      return;
    }
    if (rDate.getTime() <= pDate.getTime()) {
      setDateError('Thời gian trả xe phải sau thời gian nhận xe!');
      return;
    }
    setDateError('');

    const query = new URLSearchParams({
      pickupBranch: pickupBranch || 'b0000000-0000-0000-0000-000000000001',
      returnBranch: returnBranch || pickupBranch || 'b0000000-0000-0000-0000-000000000001',
      pickupAt: pickupAt,
      returnAt: returnAt,
    });
    router.push(`/vehicles?${query.toString()}`);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {/* Header Navigation */}
      <header className="bg-slate-900 border-b border-slate-800 text-white sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-black bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
              MOTO-GO
            </span>
            <span className="text-xs bg-indigo-500/30 text-indigo-300 font-semibold px-2 py-0.5 rounded border border-indigo-400/30">
              SE100 Demo
            </span>
          </div>
          <nav className="flex items-center gap-6 text-sm font-medium text-slate-300">
            <Link href="/" className="hover:text-white transition text-white font-bold">Trang chủ</Link>
            <Link href="/vehicles" className="hover:text-white transition">Dòng xe</Link>
            <Link href="/blog" className="hover:text-white transition">Cẩm nang</Link>
            <Link href="/my-rentals" className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-lg transition">
              Đơn thuê của tôi
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 text-white py-20 px-4 text-center">
        <div className="max-w-4xl mx-auto space-y-4">
          <span className="inline-block px-3 py-1 bg-indigo-500/20 text-indigo-300 text-xs font-semibold rounded-full border border-indigo-400/30">
            Hệ thống Quản lý Dịch vụ Thuê Xe Máy • Đồ Án SE100
          </span>
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight">
            Thuê xe máy đời mới online, <br />
            <span className="text-indigo-400">giữ chỗ 15 phút</span> & giá niêm yết minh bạch
          </h1>
          <p className="text-slate-400 max-w-2xl mx-auto text-base md:text-lg">
            Hệ thống tích hợp thuật toán kiểm tra khả dụng theo thời gian thực, tự động khóa giữ xe 15 phút
            và hỗ trợ nhận/trả xe linh hoạt tại mạng lưới chi nhánh toàn quốc.
          </p>

          {/* Floating Booking Bar */}
          <form
            onSubmit={handleSearch}
            className="mt-8 bg-white text-slate-800 p-6 rounded-2xl shadow-2xl max-w-4xl mx-auto border border-slate-100 text-left"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                Đặt xe trực tuyến nhanh chóng
              </h3>
              <span className="text-xs text-slate-500">Giữ chỗ ngay trong 15 phút</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/50 hover:border-indigo-400 transition">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Trạm nhận xe</label>
                <select
                  value={pickupBranch}
                  onChange={(e) => setPickupBranch(e.target.value)}
                  className="w-full text-sm font-semibold bg-transparent focus:outline-none text-slate-800"
                >
                  {branches.map((b) => (
                    <option key={b.branch_id} value={b.branch_id}>
                      {b.branch_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/50 hover:border-indigo-400 transition">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Trạm trả xe</label>
                <select
                  value={returnBranch}
                  onChange={(e) => setReturnBranch(e.target.value)}
                  className="w-full text-sm font-semibold bg-transparent focus:outline-none text-slate-800"
                >
                  {branches.map((b) => (
                    <option key={b.branch_id} value={b.branch_id}>
                      {b.branch_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/50 hover:border-indigo-400 transition">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Thời gian nhận (Tối thiểu trước 1h)</label>
                <input
                  type="datetime-local"
                  value={pickupAt}
                  min={minPickup}
                  onChange={(e) => {
                    setPickupAt(e.target.value);
                    setDateError('');
                  }}
                  className="w-full text-xs font-medium bg-transparent focus:outline-none text-slate-800"
                />
              </div>

              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/50 hover:border-indigo-400 transition">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Thời gian trả</label>
                <input
                  type="datetime-local"
                  value={returnAt}
                  min={pickupAt || minPickup}
                  onChange={(e) => {
                    setReturnAt(e.target.value);
                    setDateError('');
                  }}
                  className="w-full text-xs font-medium bg-transparent focus:outline-none text-slate-800"
                />
              </div>
            </div>

            {dateError && (
              <div className="mt-3 p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold flex items-center gap-2">
                <span>⚠️</span> {dateError}
              </div>
            )}

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                className="w-full md:w-auto px-8 py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-lg shadow-indigo-600/30 transition text-center"
              >
                Tìm xe khả dụng &rarr;
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Mid-term Team Progress Banner (SE100 Report Preview) */}
      <section className="max-w-6xl mx-auto py-12 px-4">
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-6">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-700 bg-indigo-100 px-2.5 py-1 rounded-full">
                Báo cáo tiến độ Giữa kỳ (SE100 Mid-term Report)
              </span>
              <h2 className="text-xl font-black text-slate-900 mt-2">
                Phân chia & Đánh giá Khối lượng Công việc (Team Evaluation)
              </h2>
            </div>
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full border border-emerald-300">
              ✓ Hoàn thành Milestone 1 (Core Demo + Unit Tests)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm mt-4">
            <div className="bg-white p-4 rounded-xl border border-indigo-100 shadow-sm space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-900">THUẬN</span>
                <span className="text-xs bg-indigo-600 text-white px-2 py-0.5 rounded font-semibold">Lead Core</span>
              </div>
              <p className="text-xs text-slate-600 font-medium">Nghiệp vụ Cốt lõi & Thuật toán:</p>
              <ul className="text-xs text-slate-500 list-disc list-inside space-y-0.5">
                <li>Thuật toán kiểm tra xe trống theo ngày</li>
                <li>Khóa giữ chỗ 15 phút (15m Lock)</li>
                <li>Điều chuyển trạm chặn quá tải sức chứa</li>
              </ul>
            </div>

            <div className="bg-white p-4 rounded-xl border border-indigo-100 shadow-sm space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-900">TRẠNG</span>
                <span className="text-xs bg-amber-600 text-white px-2 py-0.5 rounded font-semibold">Ops & Finance</span>
              </div>
              <p className="text-xs text-slate-600 font-medium">Vận hành thực địa & Dòng tiền:</p>
              <ul className="text-xs text-slate-500 list-disc list-inside space-y-0.5">
                <li>Quy trình bàn giao xe (Check-out ODO/ảnh)</li>
                <li>Nhận xe (Check-in phụ phí/hư hỏng)</li>
                <li>Tích hợp cổng VNPAY & Quản lý nợ phạt</li>
              </ul>
            </div>

            <div className="bg-white p-4 rounded-xl border border-indigo-100 shadow-sm space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-900">SANG</span>
                <span className="text-xs bg-cyan-600 text-white px-2 py-0.5 rounded font-semibold">Infra & Master</span>
              </div>
              <p className="text-xs text-slate-600 font-medium">Hạ tầng, Master Data & Báo cáo:</p>
              <ul className="text-xs text-slate-500 list-disc list-inside space-y-0.5">
                <li>Xác thực Supabase JWT & Phân quyền RBAC</li>
                <li>Master Data chi nhánh & dòng xe</li>
                <li>Dashboard thống kê KPI doanh thu</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Blog Preview Section */}
      <section className="max-w-6xl mx-auto pb-16 px-4">
        <div className="flex justify-between items-end mb-8">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Cẩm nang & Kinh nghiệm phượt</h2>
            <p className="text-slate-500 text-sm">Chia sẻ cung đường đẹp và kinh nghiệm thuê xe an toàn</p>
          </div>
          <Link href="/blog" className="text-indigo-600 hover:text-indigo-800 text-sm font-semibold">
            Xem tất cả bài viết &rarr;
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {BLOG_POSTS.slice(0, 3).map((post) => (
            <Link
              key={post.slug}
              href={`/blog/${post.slug}`}
              className="bg-white p-6 rounded-2xl border border-slate-200 hover:shadow-lg transition space-y-3 block group"
            >
              <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">
                {post.category}
              </span>
              <h3 className="font-bold text-slate-800 text-base leading-snug line-clamp-2 group-hover:text-indigo-600 transition">
                {post.title}
              </h3>
              <p className="text-xs text-slate-500 line-clamp-3 leading-relaxed">{post.summary}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
