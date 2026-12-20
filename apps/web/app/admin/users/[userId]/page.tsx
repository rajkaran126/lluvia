"use client";

import { useParams } from "next/navigation";
import { AdminUserPage } from "@/components/admin/AdminPages";

export default function Page() {
  const { userId } = useParams<{ userId: string }>();
  return <AdminUserPage userId={userId} />;
}
