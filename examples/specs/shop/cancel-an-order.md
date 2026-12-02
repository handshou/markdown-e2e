---

## app: shop

# Cancel an order

1. Sign in as the test user.
   - Expect: a welcome back message.
2. Open your orders.
   - Expect: a row that contains 1042 and Processing.
3. Open the actions menu for order 1042 and choose Cancel order.
   - Expect: a message saying order 1042 was cancelled.
   - Expect: the row for order 1042 now says Cancelled.
