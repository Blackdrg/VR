#!/bin/sh
set -eu

echo "Waiting for WordPress files and database..."
until wp core is-installed --allow-root --path=/var/www/html >/dev/null 2>&1; do
  if [ -f /var/www/html/wp-config.php ]; then
    wp core install \
      --allow-root \
      --path=/var/www/html \
      --url="${WP_URL:-http://wordpress:80}" \
      --title="Gimik Staging WooCommerce" \
      --admin_user="${WP_ADMIN_USER:-admin}" \
      --admin_password="${WP_ADMIN_PASSWORD:-stagingpass123}" \
      --admin_email="${WP_ADMIN_EMAIL:-admin@staging.local}" \
      --skip-email || true
  fi
  sleep 3
done

if ! wp plugin is-installed woocommerce --allow-root --path=/var/www/html; then
  echo "Installing WooCommerce..."
  wp plugin install woocommerce --activate --allow-root --path=/var/www/html
else
  wp plugin activate woocommerce --allow-root --path=/var/www/html || true
fi

# Seed sample products if none exist
EXISTING_PRODUCTS=$(wp post list --post_type=product --format=count --allow-root --path=/var/www/html || echo "0")
if [ "$EXISTING_PRODUCTS" = "0" ]; then
  echo "Seeding sample WooCommerce products..."
  wp post create --post_type=product --post_status=publish --post_title="Gimik Trail Running Shoes" --post_content="Lightweight waterproof trail running shoes with Vibram sole." --allow-root --path=/var/www/html
  wp post create --post_type=product --post_status=publish --post_title="Gimik Merino Wool Hoodie" --post_content="Breathable 100% merino wool hoodie for all-season comfort." --allow-root --path=/var/www/html
  wp post create --post_type=product --post_status=publish --post_title="Gimik Insulated Bottle 1L" --post_content="Double-wall vacuum insulated stainless steel bottle." --allow-root --path=/var/www/html
fi

echo "WordPress + WooCommerce staging initialization complete."
