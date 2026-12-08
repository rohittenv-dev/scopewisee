ScopeWise

Turn Unclear Requests into Clear Project Briefs

ScopeWise is a project-scoping assistant designed to help freelancers transform unclear client requests into structured, actionable, and professional project briefs.

It analyzes client requirements using a deterministic, rule-based analysis engine, identifies confirmed and uncertain information, highlights missing details, and generates clarification questions — helping freelancers understand project expectations before starting development.

ScopeWise is designed to make project requirements clearer, reduce misunderstandings, and help freelancers establish better expectations with clients.

Table of Contents

Overview

Key Features

How It Works

Deterministic Analysis Engine 2.0

Technology Stack

System Architecture

Project Structure

Getting Started

Environment Variables

Supabase Configuration

Gmail Integration

Running the Project

Testing and Build

Security

Deployment

Current Limitations

Future Improvements

Project Philosophy

Overview

Freelancers often receive project requests containing vague descriptions, incomplete requirements, uncertain budgets, and unclear timelines.

Understanding these requests manually can lead to miscommunication, incorrect assumptions, scope creep, and project delays.

ScopeWise addresses this problem by converting raw client requests into structured project briefs.

The application helps freelancers:

Understand what the client has explicitly requested.

Identify unclear or incomplete requirements.

Detect optional and excluded requirements.

Extract available budget and timeline information.

Review evidence from the original client request.

Prepare clarification questions for clients.

Create and manage editable project briefs.

Generate professional, client-ready PDF documents.

ScopeWise is a project-scoping assistant for freelancers, not a freelancer marketplace.

Key Features

1. Client Request Analysis

Paste client project descriptions directly into ScopeWise.

Analyze unstructured client requests.

Extract individual requirements from complex sentences.

Preserve original evidence from the client's request.

Identify unclear, incomplete, optional, and excluded requirements.

2. Requirement Classification

Requirements are organized into meaningful categories:

Category

Description

Confirmed

Clearly stated requirements

Unclear

Requirements that need clarification

Missing

Important information not provided

Excluded

Features or requirements explicitly excluded

3. Deterministic Analysis Engine 2.0

A rule-based analysis engine that processes client requests using structured parsing and contextual analysis.

Implemented capabilities include:

Sentence and clause-level requirement extraction.

Clause-level negation detection.

Uncertainty and hedge detection.

Optional and out-of-scope identification.

Evidence and source-position tracking.

Contextual requirement interpretation.

Structured requirement classification.

The engine is designed to provide predictable, evidence-grounded analysis without depending on an external generative AI service.

4. Vague-Term Translator

Identifies vague expressions in client requests and provides clearer explanations to help freelancers understand what additional information may be required.

5. Deliverables Checklist

Generates actionable project checklist items from the analysis.

Allows freelancers to edit checklist items.

Supports marking tasks as completed.

Helps organize project deliverables.

6. Client Clarification Questions

Generates questions based on missing or uncertain project information to help freelancers clarify expectations before development begins.

7. Editable Project Brief

Review extracted requirements.

Edit requirement descriptions.

Accept or remove individual requirements.

Restore removed requirements.

Accept confirmed requirements.

Maintain an organized project brief.

8. Client Reply Re-analysis

Freelancers can analyze additional client responses against the original project request.

The application uses new evidence to help identify resolved or updated requirements while preserving the original request and project history.

9. Version History and Comparison

Maintains project analysis snapshots.

Tracks changes between versions.

Identifies added, removed, and modified requirements.

Helps freelancers review changes in project scope.

10. Gmail Integration

ScopeWise supports read-only Gmail integration to import selected client emails directly into the project analysis workflow.

Features include:

Google OAuth authentication.

Read-only Gmail access.

Gmail account connection and disconnection.

Email listing and selection.

Import and analyze selected emails.

Secure server-side token storage and handling.

11. Client-ready PDF Export

Generate downloadable PDF documents containing organized project information, including:

Project Overview

Confirmed Requirements

Unclear / Pending Requirements

Excluded Requirements

Deliverables Checklist

Budget and Timeline information

Client Clarification Questions

12. Authentication and Project Management

User registration and login.

Freelancer profile management.

Secure project storage.

Project renaming.

Project duplication.

Project archiving and restoration.

Project deletion.

User-specific project access.

How It Works

The ScopeWise workflow:

Submit Request: Paste a client request or import a selected Gmail email.

Analyze: The deterministic analysis engine processes the request.

Classify: Requirements are separated into Confirmed, Unclear, Missing, and Excluded categories.

Review: Examine extracted requirements and supporting evidence.

Build Brief: Create an editable project brief and deliverables checklist.

Clarify: Generate questions for missing or uncertain information.

Manage: Save projects, compare versions, and analyze client replies.

Export: Download a professional PDF project brief.

Deterministic Analysis Engine 2.0

The analysis engine is the core of ScopeWise.

It uses deterministic, rule-based processing to maintain predictable and evidence-grounded results.

Implemented engine capabilities include:

Text parsing and clause extraction.

Modality and contextual interpretation.

Negation and uncertainty handling.

Evidence integrity and source-position tracking.

Requirement classification.

Structured brief generation.

Additional engine capabilities being developed include:

Advanced multi-domain requirement detection.

Domain-specific requirement interpretation.

Contradiction detection and resolution.

Requirement relationship resolution.

Parent-child requirement identification.

Subsumption analysis.

Unknown-domain extraction.

More comprehensive downstream engine integration.

The engine maintains source-position information so extracted evidence can be traced back to the original client request.

The deterministic engine remains the primary source of truth for project analysis.

External generative AI assistance is not currently integrated into the production analysis workflow.

Technology Stack

Technology

Purpose

React

Frontend application

TypeScript

Type-safe development

Vite

Development server and build tooling

Tailwind CSS

UI styling

Supabase Auth

User authentication

Supabase PostgreSQL

Database and project storage

Supabase Edge Functions

Secure backend operations

Row Level Security (RLS)

User data isolation

Google OAuth

Gmail account authorization

Gmail API

Read-only email access

Vitest

Automated testing

jsPDF / html2canvas

PDF generation

System Architecture

ScopeWise follows a frontend-and-backend architecture.

Frontend

React-based application.

TypeScript-based deterministic analysis engine.

Project management and editing interfaces.

Gmail connection and email selection interface.

PDF export functionality.

Backend

Supabase Authentication.

PostgreSQL database.

Row Level Security policies.

Supabase Edge Functions.

Secure Gmail OAuth token handling.

Analysis Workflow

Client Request → Text Parsing → Requirement Extraction → Contextual Analysis → Classification → Brief Generation → Checklist and Questions → PDF Export

Advanced domain and relationship analysis capabilities are being developed for further integration into this workflow.

Project Structure

The following is a high-level representation of the application structure. Refer to the actual repository for the complete and current file organization.

scopewise/
│
├── public/
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── engine/
│   │   ├── analyse.ts
│   │   ├── types.ts
│   │   ├── rules.ts
│   │   ├── textParser.ts
│   │   ├── modalityContext.ts
│   │   ├── domainDetector.ts
│   │   ├── domainRules.ts
│   │   ├── relationshipResolver.ts
│   │   └── unknownDomainExtractor.ts
│   │
│   ├── lib/
│   ├── hooks/
│   ├── styles/
│   └── main.tsx
│
├── supabase/
│   ├── migrations/
│   ├── functions/
│   │   ├── gmail-oauth-start/
│   │   ├── gmail-oauth-callback/
│   │   ├── gmail-messages/
│   │   └── gmail-disconnect/
│   └── config.toml
│
├── package.json
├── tsconfig.json
├── vite.config.ts
└── README.md

Getting Started

Prerequisites

Make sure you have the following installed:

Node.js

npm

Git

A Supabase account

1. Clone the Repository

git clone https://github.com/rohittenv-dev/scopewisee.git

2. Navigate to the Project

cd scopewise

3. Install Dependencies

npm install

4. Configure Environment Variables

Create a .env file in the project root and configure the required Supabase environment variables.

Refer to the Environment Variables section below.

5. Start the Development Server

npm run dev

Open the application at:

http://localhost:3000

Environment Variables

Configure the following frontend environment variables:

VITE_SUPABASE_URL=YOUR_SUPABASE_PROJECT_URL
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY

Important:

Never commit .env files to GitHub.

Never expose service-role keys or private API keys in frontend code.

Keep backend secrets inside Supabase Edge Function secrets.

Supabase Configuration

ScopeWise uses Supabase for authentication, database storage, and secure backend operations.

Database

The database includes functionality for:

Freelancer profiles.

Projects and project analysis data.

Project archiving.

Gmail integration records.

Encrypted Gmail token storage.

Temporary OAuth state and PKCE information.

Migrations

Apply the Supabase database migrations in chronological order using the Supabase CLI.

npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push

Row Level Security

RLS policies ensure that authenticated freelancers can access only their own protected project and profile data.

Gmail Integration

ScopeWise integrates with Gmail through Google OAuth and the Gmail API.

Current Integration Capabilities

Connect a Gmail account.

Authorize read-only Gmail access.

View available emails.

Select individual emails for import.

Analyze selected email content.

Disconnect and reconnect Gmail accounts.

OAuth Scope

The integration uses:

https://www.googleapis.com/auth/gmail.readonly

This scope provides read-only access to Gmail data.

Important: Gmail Integration Is Currently in Testing Mode

Gmail integration is currently available in Google OAuth Testing Mode and has not yet completed public Google verification.

The integration has been tested for:

Gmail account connection and authorization.

Selected email import.

Disconnect and reconnect.

Account-level data isolation.

Secure server-side token handling.

Access is currently restricted to authorized Google OAuth test users.

If you want to connect and test your Gmail account through ScopeWise, please contact:

Email: itsdriftkid45@gmail.com

Share the Gmail address you want to use so it can be added to the authorized Google OAuth test users list.

Please note that Gmail integration access is currently limited to authorized test users. Adding an email address does not mean that the integration is publicly available to all Gmail users.

Security

OAuth state validation.

PKCE-based authorization flow.

Encrypted token storage using AES-256-GCM.

Read-only Gmail permissions.

Selected-email import workflow.

Server-side token handling.

Running the Project

Start the local development server:

npm run dev

The application runs on:

http://localhost:3000

Testing and Build

ScopeWise uses Vitest for automated testing.

Run Tests

npm run test

TypeScript and Lint Check

npm run lint

Production Build

npm run build

Latest Reported Verification

12 test files passed.

251 automated tests passed.

TypeScript checks passed.

Production build passed.

These results reflect the latest reported verification and may change as new features and tests are added.

Security

Security is an important part of ScopeWise.

Implemented security measures include:

Supabase Authentication.

PostgreSQL Row Level Security.

User-specific project access.

Server-side Gmail OAuth operations.

OAuth state validation and PKCE.

AES-256-GCM encryption for stored Gmail tokens.

Read-only Gmail API permissions.

Environment-based secret management.

Selected-email import instead of automatic full mailbox analysis.

Sensitive credentials and private keys must never be committed to the repository.

Deployment

ScopeWise is deployed using Vercel for frontend hosting together with its Supabase backend.

Live Application: https://scopewisee.vercel.app/

Frontend Build Settings

Setting

Value

Framework

Vite

Build Command

npm run build

Output Directory

dist

Install Command

npm install

Deployment Requirements

Configure frontend environment variables.

Configure Supabase Authentication redirect URLs.

Configure the deployed application origin for Gmail OAuth.

Ensure Supabase Edge Functions are deployed and configured.

Verify authentication, project management, analysis, PDF export, and Gmail integration after deployment.

Current Limitations

Advanced multi-domain detection and domain-specific interpretation are still under development.

Contradiction handling and advanced requirement relationships need further integration and validation.

Comprehensive end-to-end regression testing is pending.

Groq AI assistance is planned but not yet integrated.

Final UI redesign is pending.

Gmail integration is currently in Google OAuth Testing Mode.

Gmail access is limited to authorized test users.

Public Google OAuth verification has not yet been completed.

Outlook, Yahoo Mail, and other email providers are not currently supported.

Gmail integration uses read-only permissions.

Future Improvements

Potential future improvements include:

Optional Groq AI assistance for complex client request interpretation.

Advanced multi-domain requirement detection.

Improved contradiction and conflict detection.

Parent-child requirement relationship resolution.

Better synchronization of project briefs after client replies.

Public Google OAuth verification for broader Gmail access.

Support for additional email providers.

Enhanced project brief customization.

Improved client collaboration workflows.

Additional export formats.

More advanced project analytics.

Comprehensive end-to-end testing and UI improvements.

Project Philosophy

ScopeWise is designed around three principles:

Clarity: Help freelancers understand exactly what clients are requesting.

Evidence: Keep extracted requirements grounded in the original client request.

Control: Let freelancers review, edit, and manage the final project brief.

The goal is to reduce misunderstandings before development begins and help freelancers establish clearer project expectations.

Author

ScopeWise

Turn Unclear Requests into Clear Project Briefs.

GitHub Repository: https://github.com/rohittenv-dev/scopewisee.git

Contact: rohitt.env@gmail.com

# ScopeWise
### Turn Unclear Requests into Clear Project Briefs

ScopeWise is an AI-assisted project scoping tool designed to help freelancers transform unclear client requests into structured, actionable, and professional project briefs.

It analyzes client requirements, identifies confirmed and uncertain information, highlights missing details, and generates clarification questions — helping freelancers understand project expectations before starting development.

---

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [How It Works](#how-it-works)
- [Deterministic Analysis Engine 2.0](#deterministic-analysis-engine-20)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Supabase Configuration](#supabase-configuration)
- [Gmail Integration](#gmail-integration)
- [Running the Project](#running-the-project)
- [Testing and Build](#testing-and-build)
- [Security](#security)
- [Deployment](#deployment)
- [Current Limitations](#current-limitations)
- [Future Improvements](#future-improvements)

---

## Overview

Freelancers often receive project requests containing vague descriptions, incomplete requirements, uncertain budgets, and unclear timelines.

Understanding these requests manually can lead to miscommunication, incorrect assumptions, scope creep, and project delays.

ScopeWise addresses this problem by converting raw client requests into structured project briefs.

The application helps freelancers:

- Understand what the client has explicitly requested.
- Identify unclear or incomplete requirements.
- Detect excluded or optional requirements.
- Extract budget and timeline information.
- Identify dependencies and relationships between requirements.
- Prepare clarification questions for clients.
- Generate a professional, client-ready project brief.

**ScopeWise is a project-scoping assistant for freelancers, not a freelancer marketplace.**

---

## Key Features

### 1. Client Request Analysis

- Paste client project descriptions directly into ScopeWise.
- Analyze unstructured client requests.
- Identify individual requirements from complex sentences.
- Preserve original evidence from the client's request.
- Detect unclear, incomplete, optional, and excluded requirements.

### 2. Requirement Classification

Requirements are organized into meaningful categories:

| Category | Description |
|---|---|
| Confirmed | Clearly stated requirements |
| Unclear | Requirements that need clarification |
| Missing | Important information not provided |
| Excluded | Features or requirements explicitly excluded |

### 3. Deterministic Analysis Engine 2.0

A rule-based analysis engine that processes client requests using structured parsing and contextual analysis.

Capabilities include:

- Clause-level requirement extraction.
- Negation and uncertainty detection.
- Optional and out-of-scope identification.
- Budget and timeline extraction.
- Contradiction detection.
- Requirement relationship resolution.
- Parent-child requirement identification.
- Subsumption detection.
- Domain-specific requirement classification.
- Evidence and source-position tracking.

### 4. Domain Detection

ScopeWise supports contextual domain detection across ten project categories:

1. E-commerce
2. Business Website
3. SaaS Application
4. Admin Dashboard
5. Mobile Application
6. Booking System
7. CRM / ERP
8. Portfolio Website
9. API / Backend
10. AI Application

The engine can identify multiple relevant domains within a single project request.

### 5. Vague-Term Translator

Identifies vague expressions in client requests and provides clearer explanations to help freelancers understand what additional information may be required.

### 6. Deliverables Checklist

- Automatically generates actionable project tasks.
- Organizes related requirements.
- Supports parent-child task relationships.
- Allows freelancers to edit checklist items.
- Supports marking tasks as completed.
- Preserves checklist state during relevant editing workflows.

### 7. Client Clarification Questions

Generates evidence-based questions to help freelancers clarify missing or uncertain project details before development begins.

### 8. Editable Project Brief

- Review extracted requirements.
- Edit requirement descriptions.
- Accept or remove requirements.
- Restore removed requirements.
- Accept all confirmed requirements.
- Maintain an organized project brief.

### 9. Client Reply Re-analysis

Freelancers can analyze additional client responses against the original project request.

The application uses new evidence to identify resolved or updated requirements while preserving the original request and project history.

### 10. Version History and Comparison

- Maintains project analysis snapshots.
- Tracks changes between versions.
- Identifies added, removed, and modified requirements.
- Tracks classification and evidence changes.
- Supports comparison of budget, timeline, relationships, and checklist-related changes.
- Maintains compatibility with legacy project data.

### 11. Gmail Integration

ScopeWise supports Gmail integration to import selected client emails directly into the project analysis workflow.

Features include:

- Google OAuth authentication.
- Read-only Gmail access.
- Gmail account connection and disconnection.
- Email listing and selection.
- Import and analyze selected emails.
- Email content sanitization before analysis.
- Secure token storage and handling.

### 12. Client-ready PDF Export

Generate downloadable PDF documents containing organized project information, including:

- Project Overview
- Confirmed Requirements
- Unclear / Pending Requirements
- Excluded Requirements
- Deliverables Checklist
- Budget and Timeline
- Client Clarification Questions

### 13. Authentication and Project Management

- User registration and login.
- Freelancer profile management.
- Secure project storage.
- Project renaming.
- Project duplication.
- Project archiving and restoration.
- Project deletion.
- User-specific project access.

---

## How It Works

The ScopeWise workflow:

1. **Submit Request:** Paste a client request or import a selected Gmail email.
2. **Analyze:** The deterministic analysis engine processes the request.
3. **Classify:** Requirements are separated into Confirmed, Unclear, Missing, and Excluded categories.
4. **Review:** Examine extracted requirements and supporting evidence.
5. **Build Brief:** Create an editable project brief and deliverables checklist.
6. **Clarify:** Generate questions for missing or uncertain information.
7. **Manage:** Save projects, compare versions, and analyze client replies.
8. **Export:** Download a professional PDF project brief.

---

## Deterministic Analysis Engine 2.0

The analysis engine is the core of ScopeWise.

It uses deterministic, rule-based processing to maintain predictable and evidence-grounded results.

Major engine components include:

- Text parsing and clause extraction.
- Modality and contextual interpretation.
- Negation and uncertainty handling.
- Domain detection and domain-specific rules.
- Budget and timeline extraction.
- Contradiction resolution.
- Requirement relationship resolution.
- Subsumption analysis.
- Unknown-domain extraction.
- Evidence integrity validation.
- Structured brief generation.

The engine maintains source-position information so extracted evidence can be traced back to the original client request.

The deterministic engine remains the source of truth for project analysis.

---

## Technology Stack

| Technology | Purpose |
|---|---|
| React | Frontend application |
| TypeScript | Type-safe development |
| Vite | Development server and build tooling |
| Tailwind CSS | UI styling |
| Supabase Auth | User authentication |
| Supabase PostgreSQL | Database and project storage |
| Supabase Edge Functions | Secure backend operations |
| Row Level Security (RLS) | User data isolation |
| Google OAuth | Gmail account authorization |
| Gmail API | Read-only email access |
| Vitest | Automated testing |
| jsPDF / html2canvas | PDF generation |

---

## System Architecture

ScopeWise follows a frontend-and-backend architecture.

**Frontend**
- React-based application.
- TypeScript-based deterministic analysis engine.
- Project management and editing interfaces.
- Gmail connection and email selection interface.
- PDF export functionality.

**Backend**
- Supabase Authentication.
- PostgreSQL database.
- Row Level Security policies.
- Supabase Edge Functions.
- Secure Gmail OAuth token handling.

**Analysis Workflow**

Client Request → Text Parsing → Requirement Extraction → Contextual Analysis → Domain Detection → Relationship Resolution → Classification → Brief Generation → Checklist and Questions → PDF Export

---

## Project Structure

The following is a high-level representation of the application structure. Refer to the actual repository for the complete and current file organization.

```text
scopewise/
│
├── public/
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── engine/
│   │   ├── analyse.ts
│   │   ├── types.ts
│   │   ├── rules.ts
│   │   ├── textParser.ts
│   │   ├── modalityContext.ts
│   │   ├── domainDetector.ts
│   │   ├── domainRules.ts
│   │   ├── relationshipResolver.ts
│   │   └── unknownDomainExtractor.ts
│   │
│   ├── lib/
│   ├── hooks/
│   ├── styles/
│   └── main.tsx
│
├── supabase/
│   ├── migrations/
│   ├── functions/
│   │   ├── gmail-oauth-start/
│   │   ├── gmail-oauth-callback/
│   │   ├── gmail-messages/
│   │   └── gmail-disconnect/
│   └── config.toml
│
├── package.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```

---

## Getting Started

### Prerequisites

Make sure you have the following installed:

- Node.js
- npm
- Git
- A Supabase account

### 1. Clone the Repository

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
```

### 2. Navigate to the Project

```bash
cd scopewise
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Create a `.env` file in the project root and configure the required Supabase environment variables.

Refer to the Environment Variables section below.

### 5. Start the Development Server

```bash
npm run dev
```

Open the application at:

```text
http://localhost:3000
```

---

## Environment Variables

Configure the following frontend environment variables:

```env
VITE_SUPABASE_URL=YOUR_SUPABASE_PROJECT_URL
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

**Important:**
- Never commit `.env` files to GitHub.
- Never expose service-role keys or private API keys in frontend code.
- Keep backend secrets inside Supabase Edge Function secrets.

---

## Supabase Configuration

ScopeWise uses Supabase for authentication, database storage, and secure backend operations.

### Database

The database includes functionality for:

- Freelancer profiles.
- Projects and project analysis data.
- Project archiving.
- Gmail integration records.
- Encrypted Gmail token storage.
- Temporary OAuth state and PKCE information.

### Migrations

Apply the Supabase database migrations in chronological order using the Supabase CLI.

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

### Row Level Security

RLS policies ensure that authenticated freelancers can access only their own protected project and profile data.

---

## Gmail Integration

ScopeWise integrates with Gmail through Google OAuth and the Gmail API.

### Current Integration Capabilities

- Connect a Gmail account.
- Authorize read-only Gmail access.
- View available emails.
- Select individual emails for import.
- Analyze selected email content.
- Disconnect and reconnect Gmail accounts.

### OAuth Scope

The integration uses:

```text
https://www.googleapis.com/auth/gmail.readonly
```

This scope provides read-only access to Gmail data.

### Important: Gmail Integration Is Currently in Testing Mode

**Gmail integration is currently available in Google OAuth Testing Mode and has not yet completed public Google verification.**

Access is therefore restricted to authorized Google OAuth test users.

If you want to connect and test your Gmail account through ScopeWise, please contact:

**Email:** itsdriftkid45@gmail.com

Share the Gmail address you want to use so it can be added to the authorized Google OAuth test users list.

Please note that Gmail integration access is currently limited to authorized test users. Adding an email address does not mean that the integration is publicly available to all Gmail users.

### Security

- OAuth state validation.
- PKCE-based authorization flow.
- Encrypted token storage using AES-256-GCM.
- Read-only Gmail permissions.
- Selected-email import workflow.
- Server-side token handling.

---

## Running the Project

Start the local development server:

```bash
npm run dev
```

The application runs on:

```text
http://localhost:3000
```

---

## Testing and Build

ScopeWise uses Vitest for automated testing.

### Run Tests

```bash
npm run test
```

### TypeScript and Lint Check

```bash
npm run lint
```

### Production Build

```bash
npm run build
```

These commands help verify application functionality, type safety, and production build compatibility.

---

## Security

Security is an important part of ScopeWise.

Implemented security measures include:

- Supabase Authentication.
- PostgreSQL Row Level Security.
- User-specific project access.
- Server-side Gmail OAuth operations.
- OAuth state validation and PKCE.
- AES-256-GCM encryption for stored Gmail tokens.
- Read-only Gmail API permissions.
- Environment-based secret management.
- Selected-email import instead of automatic full mailbox analysis.

Sensitive credentials and private keys must never be committed to the repository.

---

## Deployment

ScopeWise can be deployed using a frontend hosting platform that supports Vite applications, together with its existing Supabase backend.

### Frontend Build Settings

| Setting | Value |
|---|---|
| Framework | Vite |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Install Command | `npm install` |

### Deployment Requirements

- Configure frontend environment variables.
- Configure Supabase Authentication redirect URLs.
- Configure the deployed application origin for Gmail OAuth.
- Ensure Supabase Edge Functions are deployed and configured.
- Verify authentication, project management, analysis, PDF export, and Gmail integration after deployment.

---

## Current Limitations

- Gmail integration is currently in Google OAuth Testing Mode.
- Gmail access is limited to authorized test users.
- Public Gmail OAuth verification has not yet been completed.
- Outlook, Yahoo Mail, and other email providers are not currently supported.
- Gmail integration uses read-only permissions.
- External generative AI is not currently part of the production analysis workflow.
- Analysis is primarily powered by the deterministic rule-based engine.

---

## Future Improvements

Potential future improvements include:

- Public Google OAuth verification for broader Gmail access.
- Support for additional email providers.
- Enhanced project brief customization.
- Improved client collaboration workflows.
- Additional export formats.
- More advanced project analytics.
- Further improvements to requirement interpretation.

---

## Project Philosophy

ScopeWise is designed around three principles:

1. **Clarity:** Help freelancers understand exactly what clients are requesting.
2. **Evidence:** Keep extracted requirements grounded in the original client request.
3. **Control:** Let freelancers review, edit, and manage the final project brief.

The goal is to reduce misunderstandings before development begins and help freelancers establish clearer project expectations.

---

## Author

**ScopeWise**

*Turn Unclear Requests into Clear Project Briefs.*

GitHub Repository:https://github.com/rohittenv-dev/scopewisee.git

Contact:rohitt.env@gmail.com

---

