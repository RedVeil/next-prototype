import { AddInvoiceButton } from "../portal/seller-controls"

export default function Page() {
  return (
    <main className="p-10">
      <AddInvoiceButton
        organisations={[
          { id: "org-1", legalName: "Northwind" },
          { id: "org-2", legalName: "Contoso" },
        ]}
      />
    </main>
  )
}
