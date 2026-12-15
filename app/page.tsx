import Link from "next/link";
import { CourseCover } from "@/components/course-cover";

export default function Home() {
  return (
    <section className="training-welcome">
      <div className="training-welcome-copy">
        <p className="course-kicker">Internship training</p>
        <h1>Build your skills for the web.</h1>
        <p className="training-welcome-description">
          Follow a guided Full Stack Development course, from your first web page to a complete
          application.
        </p>
        <div className="button-row">
          <Link className="button button-primary" href="/sign-in">
            Sign in <span aria-hidden="true">→</span>
          </Link>
          {process.env.NODE_ENV === "development" && (
            <Link className="button button-secondary" href="/dev/components">
              Open component preview <span aria-hidden="true">↗</span>
            </Link>
          )}
        </div>
      </div>
      <div className="training-welcome-art">
        <CourseCover slug="full-stack-development" priority />
      </div>
    </section>
  );
}
