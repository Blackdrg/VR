import type { LoaderFunctionArgs } from "react-router";
import { redirect, Form, useLoaderData } from "react-router";

import { login } from "../../shopify.server";

import styles from "./styles.module.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return { showForm: Boolean(login) };
};

export default function App() {
  const { showForm } = useLoaderData<typeof loader>();

  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>Gimik AI Product FAQ</h1>
        <p className={styles.text}>
          Turn pre-purchase shopper doubts into Add-to-Cart conversions with a
          fast, grounded AI Q&amp;A widget right below your Add to Cart button.
        </p>
        {showForm && (
          <Form className={styles.form} method="post" action="/auth/login">
            <label className={styles.label}>
              <span>Shop domain</span>
              <input className={styles.input} type="text" name="shop" />
              <span>e.g: my-shop-domain.myshopify.com</span>
            </label>
            <button className={styles.button} type="submit">
              Log in
            </button>
          </Form>
        )}
        <p className={styles.text}>
          Non-Shopify store?{" "}
          <a href="/connect">Connect WooCommerce / BigCommerce / Custom Store →</a>
          {" · "}
          <a href="/pricing">Plans &amp; Pricing →</a>
          {" · "}
          <a href="/demo.html">Try SDK Widget Demo →</a>
        </p>
        <ul className={styles.list}>
          <li>
            <strong>Grounded in Your Store</strong>. Answers strictly from
            your synced product specs, variants, and shipping/return policies.
          </li>
          <li>
            <strong>Zero-Latency Smart Cache</strong>. Repeated questions hit
            the cache in under 80ms at zero AI cost, with merchant answer pinning.
          </li>
          <li>
            <strong>Conversion Attribution</strong>. Track helpfulness votes
            and post-answer Add-to-Cart conversions from your Shopify Admin.
          </li>
        </ul>
      </div>
    </div>
  );
}
