import type { User, UserIdentity, WorkspaceRole } from "./types.ts";
import { isValidPin, isValidUsername, normalizeUsername } from "./auth-identity.ts";

export const userJobTitles = ["Super Admin", "Content Creator", "Creative Designer", "Support Marketing", "Finance", "Tim Konten", "Anggota tim", "Guest"];
type AssignableWorkspaceRole = Exclude<WorkspaceRole, "admin">;
export type UserAccessLevel = AssignableWorkspaceRole | "kpi_editor";

export const accessLevels: Array<{ value: UserAccessLevel; label: string; description: string }> = [
  { value: "owner", label: "Super Admin", description: "Kelola workspace, campaign, tugas, persetujuan, serta user dan level akses." },
  { value: "kpi_editor", label: "Editor KPI", description: "Akses Anggota tim dengan izin menambah dan mengedit KPI pada campaign aktif." },
  { value: "member", label: "Anggota tim", description: "Jalankan pekerjaan dan ajukan perubahan status tugas yang ditugaskan kepada Anda." },
  { value: "viewer", label: "Viewer", description: "Lihat data workspace dengan akses baca saja." },
];
export type ManagedUserInput = { name: string; username: string; email: string; whatsapp: string; role: string; accessRole: WorkspaceRole; canEditCampaignKpis?: boolean; pin?: string; avatarUrl?: string | null };
// Keep the legacy database enum readable, while exposing one privileged level.
export const normalizeAccessRole = (role?: WorkspaceRole): AssignableWorkspaceRole => role === "admin" ? "owner" : role || "member";
export const profileJobTitle = (title: string) => ["CMO", "Admin", "CMO / Admin"].includes(title) ? "Super Admin" : title;
export const canManageUsers = (identity?: Pick<UserIdentity, "accessRole"> | null) => normalizeAccessRole(identity?.accessRole) === "owner";
export const isWorkspaceRole = (value: unknown): value is AssignableWorkspaceRole => value === "owner" || value === "member" || value === "viewer";
export function roleForJobTitle(title: string): AssignableWorkspaceRole {
  return profileJobTitle(title) === "Super Admin" ? "owner" : title === "Guest" ? "viewer" : "member";
}
export const userAccessRole = (user: Pick<User, "accessRole" | "role">): AssignableWorkspaceRole => normalizeAccessRole(user.accessRole || roleForJobTitle(user.role));

export function userAccessLevel(user: Pick<User, "accessRole" | "role" | "canEditCampaignKpis">): UserAccessLevel {
  const role = userAccessRole(user);
  return role === "member" && user.canEditCampaignKpis === true ? "kpi_editor" : role;
}

export function accessForUserLevel(level: UserAccessLevel): Pick<ManagedUserInput, "accessRole" | "canEditCampaignKpis"> {
  if (level === "kpi_editor") return { accessRole: "member", canEditCampaignKpis: true };
  return { accessRole: level, canEditCampaignKpis: false };
}

export function isValidCampaignKpiPermission(role: WorkspaceRole, permission: unknown): permission is boolean | undefined {
  return permission === undefined || permission === false || (role === "member" && permission === true);
}

export function validateManagedUser(input: ManagedUserInput, creating = false) {
  if (input.name.trim().length < 2) return "Nama lengkap minimal 2 karakter.";
  if (!isValidUsername(input.username)) return "Username harus 3–32 karakter dan diawali huruf.";
  if (creating && normalizeUsername(input.username).startsWith("demo.")) return "Username demo dicadangkan untuk akun Super Admin bawaan.";
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) return "Email profil tidak valid.";
  if (input.whatsapp && input.whatsapp.trim().length < 8) return "Nomor WhatsApp minimal 8 karakter.";
  if (!userJobTitles.includes(input.role)) return "Peran pekerjaan tidak valid.";
  if (!isWorkspaceRole(input.accessRole)) return "Level akses tidak valid.";
  if (!isValidCampaignKpiPermission(input.accessRole, input.canEditCampaignKpis)) return "Izin Editor KPI hanya dapat diberikan pada level Anggota tim.";
  if (creating && !isValidPin(input.pin || "")) return "PIN harus terdiri dari 6 angka.";
  return null;
}

const retiredDemoNames = new Set(["demo.cmo", "demo.content.creator", "demo.creative.designer", "demo.support.marketing", "demo.finance", "demo.guest"]);
const legacySeedNames = new Set(["andi.saputra", "rani.putri", "dimas.arya", "sinta.dewi"]);
export function cleanLocalUsers(users: User[], owner: User): User[] {
  const savedOwner = users.find((user) => normalizeUsername(user.username) === owner.username);
  const kept = users.filter((user) => {
    const username = normalizeUsername(user.username);
    return username !== owner.username && !retiredDemoNames.has(username) && !(legacySeedNames.has(username) && !user.id && !user.accessRole);
  });
  const result: User[] = [{ ...owner, ...savedOwner, id: savedOwner?.id || owner.id, accessRole: "owner", status: "Aktif" }, ...kept];
  return result.map((user) => ({ ...user, role: profileJobTitle(user.role), accessRole: userAccessRole(user) }));
}
