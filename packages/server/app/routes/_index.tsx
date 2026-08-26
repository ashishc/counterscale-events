import { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction, Form, useActionData, useLoaderData, useNavigation, redirect } from "react-router";
import {
    Alert,
    Button,
    Card,
    PasswordInput,
    Stack,
    Text,
    Title,
} from "@mantine/core";
import { getUser, login, isAuthEnabled } from "~/lib/auth";

export const meta: MetaFunction = () => {
    return [
        { title: "Analite: Web Analytics" },
        { name: "description", content: "Analite: Web Analytics" },
    ];
};

export async function loader({ request, context }: LoaderFunctionArgs) {
    const env = context.cloudflare.env;
    const user = await getUser(request, env);
    const authEnabled = isAuthEnabled(env);
    
    // Return auth status to conditionally render the login form
    return { user, authEnabled };
}

export async function action({ request, context }: ActionFunctionArgs) {
    const env = context.cloudflare.env;
    
    // If auth is disabled, this action shouldn't be called, but handle it gracefully
    if (!isAuthEnabled(env)) {
        return redirect("/dashboard");
    }
    
    const formData = await request.formData();
    const password = formData.get("password");

    if (typeof password !== "string" || !password) {
        return { error: "Password is required" };
    }

    try {
        return await login(request, password, env);
    } catch {
        return { error: "Invalid password" };
    }
}

export default function Index() {
    const { user, authEnabled } = useLoaderData<typeof loader>();
    const actionData = useActionData<typeof action>();
    const navigation = useNavigation();
    const isSubmitting = ["submitting", "loading"].includes(navigation.state);

    return (
        <Stack align="center" justify="center" mih="60vh">
            <Card maw={400} w="100%" p="xl">
                <Stack gap="lg">
                    <Stack gap={4} align="center" ta="center">
                        <Title order={1} fz="h2">
                            Welcome to Analite
                        </Title>
                        <Text c="dimmed" size="sm">
                            {!authEnabled
                                ? "Access your analytics dashboard."
                                : user?.authenticated
                                  ? "Continue to access your analytics dashboard."
                                  : "Enter your password to access the dashboard."}
                        </Text>
                    </Stack>

                    {!authEnabled || user?.authenticated ? (
                        <Button component="a" href="/dashboard" fullWidth>
                            Go to dashboard
                        </Button>
                    ) : (
                        <Form method="post">
                            <Stack gap="sm">
                                {/* PasswordInput, so the value can be revealed --
                                    a masked field with no reveal is the main cause
                                    of "invalid password" on a correct password. */}
                                <PasswordInput
                                    id="password"
                                    name="password"
                                    label="Password"
                                    placeholder="Enter your password"
                                    required
                                    disabled={isSubmitting}
                                    error={actionData?.error ? true : undefined}
                                />
                                {actionData?.error && (
                                    <Alert
                                        role="alert"
                                        color="red"
                                        variant="light"
                                        p="xs"
                                    >
                                        <Text size="sm">
                                            {actionData.error}
                                        </Text>
                                    </Alert>
                                )}
                                <Button
                                    type="submit"
                                    fullWidth
                                    loading={isSubmitting}
                                >
                                    {isSubmitting ? "Signing in..." : "Sign in"}
                                </Button>
                            </Stack>
                        </Form>
                    )}
                </Stack>
            </Card>
        </Stack>
    );
}
