import Workspace from "@/components/workspace";
export default function Page() {
  return (
    <Workspace
      liveConfigured={Boolean(
        process.env.COHOST_DATABASE_URL &&
          process.env.BETTER_AUTH_SECRET &&
          process.env.COHOST_OWNER_EMAIL,
      )}
    />
  );
}
