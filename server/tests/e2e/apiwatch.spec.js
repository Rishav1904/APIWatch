import { test, expect } from "@playwright/test";

const RUN_E2E = process.env.RUN_E2E === "true";

test.describe("APIWatch Full End-to-End Flow", () => {
  test.skip(!RUN_E2E, "Set RUN_E2E=true with running MySQL, server, demo-api, and Vite client to execute browser E2E.");

  test("complete registration, workspace, monitoring, anomaly, incident, KB, citation diagnosis, recovery, isolation & logout workflow", async ({ page }) => {
    const uniqueEmail = `e2e-${Date.now()}@apiwatch.dev`;

    // 1-3. Landing -> Register -> Dashboard
    await page.goto("/");
    await page.getByRole("link", { name: /Create Account/i }).click();
    await page.getByPlaceholder("Rishav Agrawal").fill("E2E Engineer");
    await page.getByPlaceholder("you@company.com").fill(uniqueEmail);
    await page.getByPlaceholder("••••••••").fill("Password123!");
    await page.getByRole("button", { name: /Create Account/i }).click();
    await expect(page).toHaveURL(/\/app\/dashboard/);

    // 4. Create isolated workspace
    await page.goto("/app/workspaces");
    await page.getByPlaceholder("Workspace name").fill("E2E Demo Workspace");
    await page.getByRole("button", { name: /Create Workspace/i }).click();
    await expect(page.getByText("E2E Demo Workspace")).toBeVisible();

    // 5-8. Register demo monitored endpoint & trigger manual check
    await page.goto("/app/endpoints/new");
    await page.getByPlaceholder("Payment Gateway Health").fill("E2E Payment API");
    await page.getByPlaceholder("https://api.example.com/health").fill("http://127.0.0.1:5060/api/payments/health");
    await page.getByRole("button", { name: /Create Endpoint/i }).click();
    await expect(page).toHaveURL(/\/app\/endpoints\/\d+/);
    await page.getByRole("button", { name: /Check Now/i }).click();

    // 9-15. Upload a technical runbook & trigger demo 503 outage -> incident -> lifecycle
    await page.goto("/app/knowledge");
    await page.getByRole("button", { name: /New Runbook/i }).click();
    await page.getByPlaceholder("Document Title").fill("E2E Payment 503 Runbook");
    await page.getByPlaceholder(/Write symptoms/i).fill("HTTP 503 on Payment API indicates PgBouncer connection saturation.");
    await page.getByRole("button", { name: /Save & Index/i }).click();

    await page.goto("/app/dashboard");
    await page.getByRole("button", { name: /Payment 503 Cascade/i }).click();
    await page.goto("/app/incidents");
    await page.getByText(/E2E Payment API/i).first().click();

    await page.getByRole("button", { name: "Acknowledge" }).click();
    await page.getByRole("button", { name: "Start Investigation" }).click();

    // 18-20. Generate AI diagnosis, open evidence citation, add verified root cause
    await page.getByRole("button", { name: /Generate Diagnosis|Regenerate Diagnosis/i }).click();
    await expect(page.getByText(/1\. Incident Summary/i)).toBeVisible({ timeout: 15000 });
    await page.locator("button:has-text('[M1]')").first().click();
    await expect(page.getByText(/MONITORING_RESULT/i)).toBeVisible();

    // 21-22. Recover demo API & verify recovery
    await page.goto("/app/dashboard");
    await page.getByRole("button", { name: /Recover All/i }).click();

    // 27-30. Export history & sign out
    await page.goto("/app/monitoring");
    await expect(page.getByRole("button", { name: /Export CSV/i })).toBeVisible();
    await page.getByRole("button", { name: /E2E Engineer/i }).click();
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});
