import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/ipc";

export const coursesKey = ["catalog", "courses"] as const;

// Leituras do banco local: falha não é transitória como rede — mostra o erro já, com "Tentar novamente".
export const useCourses = (enabled = true) => useQuery({ queryKey: coursesKey, queryFn: api.catalogCourses, enabled, retry: false });

export const useCourse = (courseId: string | undefined) =>
  useQuery({ queryKey: ["catalog", "course", courseId], queryFn: () => api.catalogCourse(courseId!), enabled: !!courseId, retry: false });

export const useDriveStructure = (folderId: string | null) =>
  useQuery({ queryKey: ["drive", folderId], queryFn: () => api.driveStructure(folderId), retry: false });
