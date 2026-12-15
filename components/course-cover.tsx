import Image from "next/image";
import cover from "@/public/full-stack-course.webp";

export function CourseCover({
  slug,
  sizes = "(min-width: 800px) 500px, 90vw",
  priority = false,
}: {
  slug: string;
  sizes?: string;
  priority?: boolean;
}) {
  if (!slug.startsWith("full-stack-development"))
    return (
      <div className="generic-course-cover" aria-hidden="true">
        <span>{"</>"}</span>
      </div>
    );
  return (
    <Image className="course-cover-image" src={cover} alt="" sizes={sizes} preload={priority} />
  );
}
