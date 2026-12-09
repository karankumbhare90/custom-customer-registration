
import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

const CUSTOMER_CHECK_QUERY = `#graphql
  query checkCustomer($query: String!) {
    customers(first: 1, query: $query) {
      nodes {
        email
      }
    }
  }
`;

export async function action({ request }: ActionFunctionArgs) {
  try {
    if (request.method !== "POST") {
      return Response.json(
        { success: false, message: "Method not allowed" },
        { status: 405 }
      );
    }

    let proxyContext;

    try {
    proxyContext = await authenticate.public.appProxy(request);
    } catch (authError) {
    console.error("APP PROXY AUTH ERROR:", authError);

    return Response.json(
        { success: false, message: "App Proxy authentication failed" },
        { status: 401 }
    );
    }

    const { admin } = proxyContext;

    if (!admin) {
      return Response.json(
        { success: false, message: "Authentication failed" },
        { status: 401 }
      );
    }

    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json(
        { success: false, message: "Invalid email address" },
        { status: 400 }
      );
    }

    const response = await admin.graphql(CUSTOMER_CHECK_QUERY, {
      variables: {
        query: `email:${email}`
      }
    });

    const result = await response.json();

    if (result.errors?.length) {
      console.error("Shopify GraphQL errors:", result.errors);
      throw new Error("Shopify customer search failed");
    }

    const customers = result.data?.customers?.nodes || [];

    const exists = customers.some(
      (customer: { email: string | null }) =>
        customer.email?.toLowerCase() === email
    );

    return Response.json({
      success: true,
      exists,
      message: exists
        ? "Email has already been taken"
        : "Email is available"
    });

  } catch (error) {
    console.error("Customer email check failed:", error);

    return Response.json(
      { success: false, message: "Unable to verify email" },
      { status: 500 }
    );
  }
}
