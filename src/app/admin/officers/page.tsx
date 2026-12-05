import type { Metadata } from "next";
import { requireUniversityRole } from "@/lib/auth/guards";
import { listAcademicNodes } from "@/lib/services/academic";
import { listStudents } from "@/lib/services/admin";
import { listOfficers } from "@/lib/services/officers";
import { OfficerConsole } from "@/components/admin/officer-console";

export const metadata: Metadata = { title: "Officers" };
export const dynamic = "force-dynamic";

export default async function OfficersPage() {
  const user = await requireUniversityRole(["UNIVERSITY_ADMIN"]);
  const [officers, students, nodes] = await Promise.all([
    listOfficers(user.universityId),
    listStudents(user.universityId, { status: "VERIFIED", page: 1 }),
    listAcademicNodes(user.universityId),
  ]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-h1 text-fg">Officers</h1>
        <p className="mt-1 max-w-2xl text-small text-fg-muted">
          Officers post to one part of the academic tree, at any level inside it. Every assignment and removal keeps
          a reason in the audit log.
        </p>
      </header>
      <OfficerConsole
        officers={officers.map((officer) => ({
          id: officer.id,
          username: officer.username,
          fullName: officer.fullName,
          nodeName: officer.nodeName,
          nodeType: officer.nodeType,
          createdAt: officer.createdAt.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }),
        }))}
        students={students.rows.map((student) => ({
          id: student.id,
          fullName: student.fullName,
          username: student.username,
        }))}
        nodes={nodes.map((node) => ({
          id: node.id,
          label: `${node.type === "COLLEGE" ? "College" : node.type === "FACULTY" ? "Faculty" : "Department"} of ${node.name}`,
        }))}
      />
    </div>
  );
}
