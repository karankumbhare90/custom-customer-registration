
import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);

  if (!session) {
    return Response.json(
      { success: false, message: "Shopify app session not found" },
      { status: 401 }
    );
  }

  return Response.json({
    success: true,
    message: "Customer Registration App Proxy connected!",
    shop: session.shop,
  });
}
