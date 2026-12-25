
import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

const CUSTOMER_BY_EMAIL_QUERY = `#graphql
  query customerByEmail($query: String!) {
    customers(first: 1, query: $query) {
      edges {
        node {
          id
          firstName
          lastName
          email
          tags
        }
      }
    }
  }
`;

const CUSTOMER_UPDATE_MUTATION = `#graphql
  mutation customerUpdate($input: CustomerInput!) {
    customerUpdate(input: $input) {
      customer {
        id
        firstName
        lastName
        email
        tags
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const CUSTOMER_EMAIL_MARKETING_CONSENT_UPDATE_MUTATION = `#graphql
  mutation customerEmailMarketingConsentUpdate($input: CustomerEmailMarketingConsentUpdateInput!) {
    customerEmailMarketingConsentUpdate(input: $input) {
      customer {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const CUSTOMER_CREATE_MUTATION = `#graphql
  mutation customerCreate($input: CustomerInput!) {
    customerCreate(input: $input) {
      customer {
        id
        firstName
        lastName
        email
        tags
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const CUSTOMER_DELETE_MUTATION = `#graphql
  mutation customerDelete($input: CustomerDeleteInput!) {
    customerDelete(input: $input) {
      deletedCustomerId
      userErrors {
        field
        message
      }
    }
  }
`;

type MetafieldInput = {
  namespace: string;
  key: string;
  type: string;
  value: string;
};

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    if (request.method !== "POST") {
      return Response.json(
        { success: false, message: "Method not allowed." },
        { status: 405 }
      );
    }

    // Verify Shopify App Proxy request
    const { admin } = await authenticate.public.appProxy(request);

    if (!admin) {
      return Response.json(
        { success: false, message: "Shopify authentication failed." },
        { status: 401 }
      );
    }

    const body = await request.json();

    // Customer details
    const firstName = String(body.firstName || "").trim();
    const lastName = String(body.lastName || "").trim();
    const email = String(body.email || "").trim().toLowerCase();

    if (!firstName || !lastName || !email) {
      return Response.json(
        {
          success: false,
          message: "First name, last name and email are required.",
        },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email)) {
      return Response.json(
        { success: false, message: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    // Build customer metafields
    const metafields: MetafieldInput[] = [];

    const addMetafield = (
      namespace: string,
      key: string,
      type: string,
      rawValue: unknown
    ) => {
      if (rawValue === undefined || rawValue === null) return;

      const value = String(rawValue).trim();

      if (value === "") return;

      metafields.push({
        namespace,
        key,
        type,
        value,
      });
    };

    // Delivery address checkbox
    const deliverySameAsBilling =
      body.deliverySameAsBilling === true ||
      body.deliverySameAsBilling === "true" ||
      body.deliverySameAsBilling === "Yes";

    // Business details
    const businessFields = [
      ["legal_name", body.legalBusinessName],
      ["trading_name", body.tradingName],
      ["abn", body.abn],
      ["primary_contact_name", body.primaryContactName],
      ["position", body.position],
      ["contact_phone", body.contactPhone],
      ["billing_street", body.billingStreet],
      ["billing_suburb", body.billingSuburb],
      ["billing_state", body.billingState],
      ["billing_postcode", body.billingPostcode],

      // Copy billing address when delivery is same as billing
      [
        "delivery_street",
        deliverySameAsBilling ? body.billingStreet : body.deliveryStreet,
      ],
      [
        "delivery_suburb",
        deliverySameAsBilling ? body.billingSuburb : body.deliverySuburb,
      ],
      [
        "delivery_state",
        deliverySameAsBilling ? body.billingState : body.deliveryState,
      ],
      [
        "delivery_postcode",
        deliverySameAsBilling ? body.billingPostcode : body.deliveryPostcode,
      ],

      ["completed_by", body.completedBy],
    ];

    for (const [key, value] of businessFields) {
      addMetafield(
        "business",
        key as string,
        "single_line_text_field",
        value
      );
    }

    // Registration date
    addMetafield(
      "business",
      "registration_date",
      "date",
      body.registrationDate
    );

    // Registration details confirmed: Boolean or Yes / No
    if (body.registrationDetailsConfirmed !== undefined) {
        // Registration details confirmed
        const rawConfirmation = body.registrationDetailsConfirmed;

        const registrationDetailsConfirmed =
        rawConfirmation === true ||
        rawConfirmation === "true" ||
        rawConfirmation === "Yes"
            ? "Yes"
            : "No";

        addMetafield(
        "custom",
        "registration_details_confirmed",
        "single_line_text_field",
        registrationDetailsConfirmed
        );
    }

    // Registration authorised: Boolean or Yes / No
    if (body.registrationAuthorised !== undefined) {
        // Registration authorised
        const registrationAuthorised =
        body.registrationAuthorised === true ||
        body.registrationAuthorised === "true" ||
        body.registrationAuthorised === "Yes" ||
        body.registrationAuthorised ===
            "Yes, I am authorised to register this business."
            ? "Yes, I am authorised to register this business."
            : "No";

        addMetafield(
        "custom",
        "registration_authorised",
        "single_line_text_field",
        registrationAuthorised
        );
    }

    // Delivery same as billing: Yes / No
    addMetafield(
      "custom",
      "delivery_same_as_billing",
      "single_line_text_field",
      deliverySameAsBilling ? "Yes" : "No"
    );

    // Check if customer already exists (e.g. signed in first before completing registration)
    const lookupResponse = await admin.graphql(CUSTOMER_BY_EMAIL_QUERY, {
      variables: { query: `email:${email}` },
    });
    const lookupResult = await lookupResponse.json();
    const existingCustomer =
      lookupResult.data?.customers?.edges?.[0]?.node ?? null;

    if (
      existingCustomer &&
      Array.isArray(existingCustomer.tags) &&
      existingCustomer.tags.includes("register successfully")
    ) {
      return Response.json(
        {
          success: false,
          message: "An account with this email is already registered.",
        },
        { status: 422 }
      );
    }

    // Create or update customer and metafields together
    const mergedTags = existingCustomer
      ? Array.from(
          new Set([...(existingCustomer.tags || []), "register successfully"])
        )
      : ["register successfully"];

    const response = existingCustomer
      ? await admin.graphql(CUSTOMER_UPDATE_MUTATION, {
          variables: {
            input: {
              id: existingCustomer.id,
              firstName,
              lastName,
              metafields,
              tags: mergedTags,
            },
          },
        })
      : await admin.graphql(CUSTOMER_CREATE_MUTATION, {
          variables: {
            input: {
              firstName,
              lastName,
              email,
              metafields,
              tags: mergedTags,
              emailMarketingConsent: {
                marketingState: "SUBSCRIBED",
                marketingOptInLevel: "SINGLE_OPT_IN",
              },
            },
          },
        });

    const CUSTOMER_ADDRESS_CREATE_MUTATION = `#graphql
        mutation customerAddressCreate(
            $customerId: ID!
            $address: MailingAddressInput!
            $setAsDefault: Boolean
        ) {
            customerAddressCreate(
            customerId: $customerId
            address: $address
            setAsDefault: $setAsDefault
            ) {
            address {
                id
                address1
                city
                province
                zip
                country
            }
            userErrors {
                field
                message
            }
            }
        }
        `;

    const result = await response.json();

    // GraphQL-level errors
    if (result.errors?.length) {
      console.error("Shopify GraphQL errors:", result.errors);

      return Response.json(
        {
          success: false,
          message: "Shopify could not process the registration request.",
        },
        { status: 500 }
      );
    }

    const customerResult = existingCustomer
      ? result.data?.customerUpdate
      : result.data?.customerCreate;

    // Customer creation validation errors
    if (customerResult?.userErrors?.length) {
      return Response.json(
        {
          success: false,
          message: customerResult.userErrors
            .map((error: { message: string }) => error.message)
            .join(", "),
          errors: customerResult.userErrors,
        },
        { status: 422 }
      );
    }

    const customer = customerResult?.customer;

    if (!customer) {
      throw new Error("Shopify customer creation returned no customer.");
    }

    if (existingCustomer) {
      await admin.graphql(CUSTOMER_EMAIL_MARKETING_CONSENT_UPDATE_MUTATION, {
        variables: {
          input: {
            customerId: customer.id,
            emailMarketingConsent: {
              marketingState: "SUBSCRIBED",
              marketingOptInLevel: "SINGLE_OPT_IN",
            },
          },
        },
      });
    }

    // Helper to create a Shopify customer address
    const createCustomerAddress = async (
      address: Record<string, string | undefined>,
      setAsDefault: boolean
    ) => {
    const response = await admin.graphql(
        CUSTOMER_ADDRESS_CREATE_MUTATION,
        {
        variables: {
            customerId: customer.id,
            address,
            setAsDefault,
        },
        }
    );

    const result = await response.json();

    console.log(
        "Shopify address API response:",
        JSON.stringify(result, null, 2)
    );

    if (result.errors?.length) {
        throw new Error("Shopify address creation failed.");
    }

    const addressResult = result.data?.customerAddressCreate;

    if (addressResult?.userErrors?.length) {
        console.error(
            "Shopify address validation errors:",
            JSON.stringify(addressResult.userErrors, null, 2)
        );

        throw new Error(
            addressResult.userErrors
            .map((error: { message: string }) => error.message)
            .join(", ")
        );
    }

    return addressResult?.address;
    };

    // Common customer address details
    const commonAddressDetails = {
    firstName,
    lastName,
    phone: String(body.contactPhone || "").trim() || undefined,
    };

    // Create delivery address and make it default
    const deliveryAddress = {
      ...commonAddressDetails,
      address1: String(
        (deliverySameAsBilling ? body.billingStreet : body.deliveryStreet) || ""
      ).trim(),
      city: String(
        (deliverySameAsBilling ? body.billingSuburb : body.deliverySuburb) || ""
      ).trim(),
      provinceCode: String(
        (deliverySameAsBilling ? body.billingState : body.deliveryState) || ""
      ).trim(),
      zip: String(
        (deliverySameAsBilling ? body.billingPostcode : body.deliveryPostcode) || ""
      ).trim(),
      countryCode: String(
        (deliverySameAsBilling
          ? body.billingCountryCode
          : body.deliveryCountryCode) || "AU"
      ).trim(),
    };

    // Save delivery address as default
    let savedDeliveryAddress = null;
    let savedBillingAddress = null;

    try {
      savedDeliveryAddress = await createCustomerAddress(
        deliveryAddress,
        true
      );

      // Create separate billing address only when checkbox is unchecked and address differs
      if (!deliverySameAsBilling) {
        const billingAddress = {
          ...commonAddressDetails,
          address1: String(body.billingStreet || "").trim(),
          city: String(body.billingSuburb || "").trim(),
          provinceCode: String(body.billingState || "").trim(),
          zip: String(body.billingPostcode || "").trim(),
          countryCode: String(body.billingCountryCode || "AU").trim(),
        };

        const isDuplicateAddress =
          billingAddress.address1.toLowerCase() ===
            deliveryAddress.address1.toLowerCase() &&
          billingAddress.city.toLowerCase() ===
            deliveryAddress.city.toLowerCase() &&
          billingAddress.provinceCode.toLowerCase() ===
            deliveryAddress.provinceCode.toLowerCase() &&
          billingAddress.zip.toLowerCase() ===
            deliveryAddress.zip.toLowerCase() &&
          billingAddress.countryCode.toLowerCase() ===
            deliveryAddress.countryCode.toLowerCase();

        if (!isDuplicateAddress) {
          savedBillingAddress = await createCustomerAddress(
            billingAddress,
            false
          );
        }
      }
    } catch (addressError) {
      // Roll back only if we newly created the customer
      if (!existingCustomer) {
        try {
          await admin.graphql(CUSTOMER_DELETE_MUTATION, {
            variables: { input: { id: customer.id } },
          });
        } catch (rollbackError) {
          console.error("Failed to roll back customer:", rollbackError);
        }
      }

      const message =
        addressError instanceof Error
          ? addressError.message
          : "Address could not be saved.";

      return Response.json(
        {
          success: false,
          message,
        },
        { status: 422 }
      );
    }

    return Response.json({
        success: true,
        message: "Customer registered successfully!",
        customer: {
            id: customer.id,
            firstName: customer.firstName,
            lastName: customer.lastName,
            email: customer.email,
        },
        addresses: {
            delivery: savedDeliveryAddress,
            billing: savedBillingAddress,
        },
    });
  } catch (error) {
    console.error("Customer registration error:", error);

    return Response.json(
      {
        success: false,
        message: "Something went wrong while creating your account.",
      },
      { status: 500 }
    );
  }
};
