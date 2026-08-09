<div align="center">
  <img src="https://readme-typing-svg.demolab.com?font=Inter&weight=600&size=40&pause=1000&color=F59E0B&center=true&vCenter=true&width=800&lines=CertStack;Automated+Certificate+Issuance;Immutable+Verification+Engine" alt="Typing SVG" />
  
  <br/>

  [![Status](https://img.shields.io/badge/Status-Active_Development-F59E0B?style=for-the-badge&logo=statuspage)](#)
  [![Language](https://img.shields.io/badge/Language-TypeScript-3178C6?style=for-the-badge&logo=typescript)](#)
  [![Framework](https://img.shields.io/badge/Framework-React_19-61DAFB?style=for-the-badge&logo=react)](#)
  [![License](https://img.shields.io/badge/License-MIT-000000?style=for-the-badge&logo=opensourceinitiative)](#)
</div>

<br/>

<div align="center">
  <a href="#-exterior--project-overview">🏢 Exterior</a> •
  <a href="#-reception--about-the-project">🚪 Reception</a> •
  <a href="#-vision-floor">👔 Vision</a> •
  <a href="#-product-floor">📦 Product</a> •
  <a href="#-engineering-floor">⚙️ Engineering</a> •
  <a href="#-operations-room">📊 Operations</a> •
  <a href="#-command-center">🎯 Command Center</a>
</div>

<br/>

---

## 🏢 Exterior — Project Overview

| Attribute | Details |
| :--- | :--- |
| **Project Name** | CertStack (Certificate Management System) |
| **Version** | `1.0.0-beta` |
| **Status** | Active Development |
| **Type** | Bulk Credential Issuance & Verification |
| **Primary Stack** | React, TypeScript, Wouter, TailwindCSS |
| **Repository** | [prithishmisra23/Certificate-Management-System](https://github.com/prithishmisra23/Certificate-Management-System) |

> *"Trust is not assumed; it is cryptographically verified."*

---

## 🚪 Reception — About the Project

**CertStack** is a highly robust platform for designing, issuing, and verifying digital certificates in bulk. It simplifies the tedious process of manual certificate generation, replacing it with dynamic templates, CSV bulk uploads, and automated PDF generation. 

### User Mapping
| User Persona | Primary Use Case |
| :--- | :--- |
| **Event Organizer** | Upload a CSV of attendees and bulk-issue participation certificates instantly. |
| **University Admin** | Manage secure degree issuance with custom-branded templates. |
| **Employer / Recruiter** | Scan a QR code on a certificate to verify its authenticity cryptographically. |

### The Core Problem Solved

```diff
❌ Before
- Manually editing names on hundreds of Word/Canva templates
- Sending certificates individually via manual email attachments
- Forgeries and edited PDFs destroying credential integrity

✅ After
+ Upload 1 CSV -> Generate 1000s of certificates instantly
+ Automated email dispatches with PDF attachments
+ Immutable QR code verification linking back to a secure database
```

---

## 👔 Vision Floor

### Design Philosophy
| Principle | Application |
| :--- | :--- |
| **Bulk Efficiency** | The primary workflow must support processing thousands of records without UI blocking. |
| **Immutable Truth** | Every issued certificate carries a unique, non-guessable hash for instant verification. |
| **Template Flexibility** | Drag-and-drop template designer allows infinite custom layouts. |

---

## 📦 Product Floor

### Feature Set

| Feature | Status | Description |
| :--- | :--- | :--- |
| 📄 **Template Builder** | 🟢 Live | Create custom certificate layouts with dynamic `{Name}` tags. |
| 📊 **CSV Bulk Processing** | 🟢 Live | Upload a CSV to auto-fill templates and generate batches. |
| 🔍 **Public Verification** | 🟢 Live | A public portal for employers to verify certificate IDs/QR codes. |
| 📧 **Auto-Dispatch** | 🟡 Beta | Integration with email providers (Resend) for automated delivery. |

### 🌊 User Flow: Bulk Issuance
```mermaid
flowchart TD
    A[Admin Selects Template] --> B[Upload CSV File]
    B --> C[Validate CSV Headers]
    C --> D{Headers Match Template Tags?}
    D -->|Yes| E[Batch Generate PDFs]
    D -->|No| F[Display Mapping UI Error]
    E --> G[Store Hashes in Database]
    G --> H[Dispatch Emails with Links]
```

---

## ⚙️ Engineering Floor

### System Architecture

```mermaid
graph TB
    Client[React Admin UI] --> API[Backend API]
    Public[Verification Portal] --> API
    
    API --> PDF[PDF Rendering Engine]
    API --> DB[(PostgreSQL)]
    API --> Email[Resend/SMTP]
    
    PDF --> Storage[(Blob Storage / S3)]
```

### Technology Stack
| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Frontend Framework** | React 19 + Vite | High-performance dashboard rendering. |
| **PDF Generation** | html2pdf / pdf-lib | Client-side and server-side PDF manipulation. |
| **Styling** | TailwindCSS | Utility-first CSS for complex table data. |

---

## 🎯 Command Center

### Current Release Status: `v1.0.0-beta`

- [x] Initial scaffold and routing (`dashboard`, `templates`, `upload-csv`, `verify`).
- [x] UI mockups for the template builder and CSV mapping.
- [x] Public verification page structure.
- [ ] **Pending:** Live backend for PDF generation and blob storage.
- [ ] **Pending:** SMTP / Resend integration for automated emailing.

### Known Limitations & Mitigation
| Incomplete Feature | Current Mitigation | Target Milestone |
| :--- | :--- | :--- |
| **PDF Rendering Engine** | Currently just visual HTML. Requires integration with puppeteer or a robust PDF generation library on the backend. | `v1.1.0` |
| **Blockchain / Hashing** | Currently using mock verification hashes. Requires secure SHA-256 or Smart Contract integration for true immutability. | `v1.2.0` |

---

<br/>

<div align="center">
  <p><i>"Verifiable achievements."</i></p>
  <img src="https://img.shields.io/github/followers/prithishmisra23?style=social" alt="GitHub followers" />
</div>
