import { redirect, type LoaderFunctionArgs } from "react-router";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { search } = new URL(request.url);
  return redirect(`/app/settings${search}`);
};
