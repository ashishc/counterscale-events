import { Link, data } from "react-router";
import { Button, Stack, Text, Title } from "@mantine/core";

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
    <Stack align="center" justify="center" gap="md" mih="60vh">
      <Title order={1} style={{ fontSize: "4rem", lineHeight: 1 }}>
        404
      </Title>
      <Text c="dimmed" size="lg">
        Oops! Page not found.
      </Text>
      <Button component={Link} to="/" size="md">
        Return home
      </Button>
    </Stack>
  );
}
