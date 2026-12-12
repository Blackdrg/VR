import { redirect, type LoaderFunctionArgs } from "react-router";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  url.searchParams.set("tab", "ai");
  return redirect(`/app/knowledge?${url.searchParams.toString()}`);
};
