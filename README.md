# Event Ticketing API That Never Double-Books

A robust and concurrency-safe Event Ticketing API designed to prevent double booking, handle simultaneous seat reservations, and ensure reliable checkout operations.

## Overview

The Event Ticketing API is a backend system designed to handle high-demand ticket reservations where multiple users may attempt to book the same seat simultaneously.

The primary goal is to guarantee that every seat is sold only once, even under heavy concurrent traffic.

The system uses Redis for temporary seat reservations, PostgreSQL for persistent data integrity, and idempotency mechanisms to prevent duplicate checkout operations.

## Key Features

- **Concurrency-Safe Booking:** Prevents multiple users from booking the same seat simultaneously.
- **Redis-Based Seat Locking:** Uses Redis locks with expiration times for temporary seat reservations.
- **Database-Level Protection:** PostgreSQL constraints ensure that a seat cannot have multiple active tickets.
- **Idempotent Checkout:** Prevents duplicate orders and payment operations when clients retry requests.
- **Order Management:** Handles pending, paid, expired, and failed order states.
- **Payment Simulation:** Simulates payment processing, including failures and timeouts.
- **RESTful API:** Provides structured endpoints for event management, seat reservations, and checkout.
- **Containerization:** Supports Docker-based deployment and environment configuration.

## System Architecture

```text
                 Client
                   |
                   v
             Backend API
                   |
          +--------+--------+
          |                 |
          v                 v
        Redis           PostgreSQL
          |                 |
     Seat Locking      Data Integrity
          |                 |
          +--------+--------+
                   |
                   v
             Checkout
                   |
                   v
            Payment Stub
                   |
                   v
            Ticket Issued
```

## Technology Stack

| Technology | Purpose |
|---|---|
| TypeScript | Backend development |
| Node.js | JavaScript runtime |
| Fastify / Express | REST API framework |
| PostgreSQL | Relational database |
| Redis | Temporary seat locking |
| Docker | Containerization |
| GitHub Actions | CI/CD automation |
| k6 / Artillery | Load testing |

## How It Works

### 1. Seat Reservation

When a user requests a seat, the API attempts to acquire a Redis lock using an atomic operation.

A temporary reservation prevents other users from reserving the same seat during the checkout process.

### 2. Database-Level Protection

PostgreSQL acts as the source of truth.

A unique database constraint ensures that only one active ticket can exist for a particular seat.

### 3. Idempotent Checkout

The checkout process uses an `Idempotency-Key` to identify repeated requests.

If a client retries the same checkout request, the API returns the previously stored response instead of creating another transaction.

### 4. Payment Processing

A payment stub simulates successful transactions, failures, and timeouts to test the reliability of the checkout workflow.

## Example API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/events/:id/holds` | Reserve selected seats |
| POST | `/orders/:id/checkout` | Process checkout |
| GET | `/events` | Retrieve available events |
| GET | `/events/:id/seats` | Retrieve seat availability |

*Adjust these endpoints according to the actual implementation.*

## Installation and Setup

### Prerequisites

- Node.js
- PostgreSQL
- Redis
- Docker and Docker Compose
- Git

### Clone Repository

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
cd YOUR_PROJECT_FOLDER
```

### Configure Environment Variables

Create a `.env` file using `.env.example` and configure the required database and Redis credentials.

```env
DATABASE_URL=your_postgresql_connection
REDIS_URL=your_redis_connection
PORT=3000
```

### Run Using Docker

```bash
docker compose up --build
```

### Run Tests

```bash
npm test
```

## Performance and Testing

The system is designed to be evaluated under concurrent booking requests.

Important performance metrics include:

- Number of concurrent users.
- Successful and failed reservation requests.
- Duplicate booking count.
- Checkout reliability.
- API response latency (p50 and p95).

| Metric | Result |
|---|---|
| Concurrent users | [Your measured result] |
| Duplicate bookings | [Your measured result] |
| p50 latency | [Your measured result] |
| p95 latency | [Your measured result] |
| Checkout retry test | [Your test result] |

*Add actual benchmark results after running your load tests. Do not use estimated values.*

## Engineering Decisions and Trade-offs

- Redis provides fast temporary seat locking, while PostgreSQL provides persistent data integrity.
- Database constraints act as the final protection against duplicate bookings.
- Idempotency keys make checkout operations safe against repeated requests.
- Temporary locks automatically expire to avoid permanently blocking seats.

## Future Improvements

- Implement a virtual waiting room for high-demand events.
- Integrate a real payment gateway.
- Add real-time seat availability updates using WebSockets.
- Implement monitoring and observability.
- Improve scalability for multiple events and venues.

## Learning Outcomes

Through this project, I explored:

- Backend API development.
- Database transactions and constraints.
- Concurrency control and race conditions.
- Redis distributed locking.
- Idempotent API design.
- Docker-based development.
- Backend reliability and performance testing.

---

**Author:** Rohan Kamble

**GitHub:** https://github.com/rohankamble1307

**Project:** Event Ticketing API That Never Double-Books
