export function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      style={{
        margin: "4px 0 0",
        fontSize: "13px",
        color: "var(--gimik-danger)",
      }}
    >
      {message}
    </p>
  );
}
