'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { useAuth } from '@/context/auth-context';

export default function KycUploadPage() {
  const { user, isAuthenticated } = useAuth();

  const [idType, setIdType] = useState('CCCD');
  const [idNumber, setIdNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [licenseClass, setLicenseClass] = useState('A1');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [address, setAddress] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (user) {
      if (user.fullName) setFullName(user.fullName);
      if (user.phone) setPhone(user.phone);
      if (user.idNumber) setIdNumber(user.idNumber);
      if (user.licenseClass) setLicenseClass(user.licenseClass);
      if (user.licenseNumber) setLicenseNumber(user.licenseNumber);
      if (user.address) setAddress(user.address);
    }
  }, [user]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('✓ Đã cập nhật và lưu hồ sơ xác minh (KYC) thành công!');
    setTimeout(() => setStatusMsg(''), 4000);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col justify-between">
      <Navbar />

      <main className="max-w-3xl w-full mx-auto py-12 px-4 space-y-8 flex-1">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full">
            Hồ sơ người dùng & Xác thực
          </span>
          <h1 className="text-3xl font-black text-slate-900 mt-2">Xác minh định danh (KYC)</h1>
          <p className="text-slate-500 text-sm mt-1">
            Xác minh CCCD/Hộ chiếu và Giấy phép lái xe để rút ngắn thủ tục bàn giao xe tại trạm chi nhánh.
          </p>
        </div>

        {!isAuthenticated && (
          <div className="p-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl text-xs flex justify-between items-center">
            <span>Bạn chưa đăng nhập. Vui lòng đăng nhập để đồng bộ thông tin hồ sơ bằng lái.</span>
            <Link href="/login?redirect=/profile/kyc" className="font-bold underline text-amber-900 ml-2">
              Đăng nhập ngay
            </Link>
          </div>
        )}

        {statusMsg && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-semibold">
            {statusMsg}
          </div>
        )}

        <form onSubmit={handleSave} className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nguyễn Văn Thuận"
                className="w-full text-sm p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Số điện thoại</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0987654321"
                className="w-full text-sm p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Loại giấy tờ định danh</label>
              <select
                value={idType}
                onChange={(e) => setIdType(e.target.value)}
                className="w-full text-sm p-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="CCCD">Căn cước công dân (CCCD)</option>
                <option value="PASSPORT">Hộ chiếu (Passport)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Số CCCD / Hộ chiếu</label>
              <input
                type="text"
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                placeholder="079201000123"
                className="w-full text-sm p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hạng Giấy phép lái xe</label>
              <select
                value={licenseClass}
                onChange={(e) => setLicenseClass(e.target.value)}
                className="w-full text-sm p-3 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="A1">Hạng A1 (&le; 125cc / 175cc cũ)</option>
                <option value="A">Hạng A (Tất cả xe trên 125cc & PKL - Luật 2024)</option>
                <option value="A2">Hạng A2 (Mô tô phân khối lớn &gt; 175cc)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Số Giấy phép lái xe (GPLX)</label>
              <input
                type="text"
                value={licenseNumber}
                onChange={(e) => setLicenseNumber(e.target.value)}
                placeholder="A1-8899123"
                className="w-full text-sm p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Địa chỉ thường trú</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="TP. Hồ Chí Minh"
              className="w-full text-sm p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h3 className="text-sm font-bold text-slate-800">Tải ảnh hồ sơ bản cứng</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="border-2 border-dashed border-slate-200 hover:border-indigo-400 rounded-2xl p-4 text-center text-xs text-slate-500 transition cursor-pointer flex flex-col items-center justify-center min-h-[110px]">
                <span className="text-xl mb-1">🪪</span>
                <span className="font-semibold text-slate-700">Mặt trước CCCD</span>
                <span className="text-[10px] text-slate-400">Nhấn để tải ảnh lên</span>
              </div>
              <div className="border-2 border-dashed border-slate-200 hover:border-indigo-400 rounded-2xl p-4 text-center text-xs text-slate-500 transition cursor-pointer flex flex-col items-center justify-center min-h-[110px]">
                <span className="text-xl mb-1">🔍</span>
                <span className="font-semibold text-slate-700">Mặt sau CCCD</span>
                <span className="text-[10px] text-slate-400">Nhấn để tải ảnh lên</span>
              </div>
              <div className="border-2 border-dashed border-slate-200 hover:border-indigo-400 rounded-2xl p-4 text-center text-xs text-slate-500 transition cursor-pointer flex flex-col items-center justify-center min-h-[110px]">
                <span className="text-xl mb-1">🏍️</span>
                <span className="font-semibold text-slate-700">Ảnh Bằng Lái Xe</span>
                <span className="text-[10px] text-slate-400">Nhấn để tải ảnh lên</span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl shadow-md transition"
          >
            Lưu và Gửi hồ sơ xác minh
          </button>
        </form>
      </main>

      <footer className="py-6 text-center text-xs text-slate-400">
        © 2026 MOTO-GO Platform • Đồ Án SE100
      </footer>
    </div>
  );
}
