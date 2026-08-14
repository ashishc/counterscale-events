import { Link, data } from "react-router";
import { Button } from "~/components/ui/button";

// The $ filename is a special convention in React Router for catch-all routes
export const path = "*";

/**
 * Returns a real 404 status alongside the page.
 *
 * Without this the route rendered its "404" UI with HTTP 200 -- a soft 404. Search
 * engines then index the page as valid content, uptime and link checkers report
 * success, and a mistyped asset path looks like a working request. `data()` sets
 * the status while still rendering the component; throwing a Response would fall
 * through to the error boundary instead.
 */
export function loader() {
  return data(null, { status: 404 });
}

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <h1 className="text-6xl font-bold text-foreground mb-4">404</h1>
      <h2 className="text-xl font-medium text-muted-foreground mb-8">Oops! Page Not Found</h2>
      <Button asChild variant="default" size="lg">
        <Link to="/">Return Home</Link>
      </Button>
    </div>
  );
} 