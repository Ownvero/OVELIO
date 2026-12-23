import Foundation

struct WorkItem: Decodable, Identifiable {
    let id: UUID
    let title: String
    let overdue: Bool
    let dueAt: String?
    let priority: String
    let dealName: String?
    let contactName: String?
}

struct Work: Decodable {
    struct Person: Decodable { let id: UUID; let name: String }
    struct Metrics: Decodable {
        let tasksToday, tasksOverdue, openDeals: Int
        let unreadThreads: Int?
    }
    let user: Person
    let kpis: Metrics
    let priorities, upcoming: [WorkItem]
}

struct Account: Decodable {
    let id: UUID
    let role: String
    var canComplete: Bool { role == "marketer" || role == "admin" }
}

enum ConsoleError: Error, LocalizedError, Equatable {
    case address, credentials, expired, denied, busy, unavailable

    var errorDescription: String? {
        switch self {
        case .address: return "Enter an HTTPS workspace address without a path, user or query."
        case .credentials: return "Check your email and password."
        case .expired: return "Your session expired. Sign in again."
        case .denied: return "Access denied. Check the workspace and your permissions."
        case .busy: return "Too many requests. Wait before trying again."
        case .unavailable: return "Unable to confirm the response. Check the workspace and your connection."
        }
    }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

// Credentials and session cookies never enter the shared URL cache, cookie jar or user defaults.
actor Console {
    let origin: String
    private let session: URLSession
    private var token: String?
    private var account: Account?

    init(address: String) throws {
        guard let parts = URLComponents(string: address.trimmingCharacters(in: .whitespacesAndNewlines)),
              parts.scheme?.lowercased() == "https",
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.path == "" || parts.path == "/", let host = parts.host?.lowercased(),
              host.range(of: "^[a-z0-9][a-z0-9.-]*$", options: .regularExpression) != nil,
              (1...65535).contains(parts.port ?? 443) else { throw ConsoleError.address }
        let port = parts.port ?? 443
        origin = "https://" + host + (port == 443 ? "" : ":\(port)")
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 30
        session = URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
    }

    deinit { session.invalidateAndCancel() }

    private func send(_ path: String, body: [String: String]? = nil) async throws -> Data {
        guard let url = URL(string: origin + path) else { throw ConsoleError.address }
        var req = URLRequest(url: url)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue(origin, forHTTPHeaderField: "Origin")
        if let token {
            req.setValue("ownvero_crm_session=\(token)", forHTTPHeaderField: "Cookie")
        } else if path != "/api/auth/login" { throw ConsoleError.expired }
        if let body {
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONEncoder().encode(body)
        }
        let (data, raw) = try await session.data(for: req)
        guard let response = raw as? HTTPURLResponse, response.url == url else { throw ConsoleError.unavailable }
        switch response.statusCode {
        case 200: break
        case 401: throw path == "/api/auth/login" ? ConsoleError.credentials : ConsoleError.expired
        case 403: throw ConsoleError.denied
        case 429: throw ConsoleError.busy
        default: throw ConsoleError.unavailable
        }
        if path == "/api/auth/login" {
            let field = response.value(forHTTPHeaderField: "Set-Cookie") ?? ""
            let cookies = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": field], for: url)
            guard let cookie = cookies.first(where: { $0.name == "ownvero_crm_session" }),
                  cookie.isSecure, cookie.isHTTPOnly,
                  cookie.value.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil
            else { throw ConsoleError.unavailable }
            token = cookie.value
        }
        return data
    }

    func login(email: String, password: String) async throws -> Account {
        let data = try await send("/api/auth/login", body: ["email": email, "password": password])
        let user = try JSONDecoder().decode(Account.self, from: data)
        account = user
        return user
    }

    func work() async throws -> Work {
        let data = try await send("/api/console/crm/my-work")
        let result = try JSONDecoder().decode(Work.self, from: data)
        guard account?.id == result.user.id else { throw ConsoleError.expired }
        return result
    }

    func complete(_ item: WorkItem) async throws {
        guard account?.canComplete == true else { throw ConsoleError.denied }
        let data = try await send("/api/console/sales/tasks/\(item.id.uuidString.lowercased())/complete", body: [:])
        struct Result: Decodable { let id: UUID; let status: String }
        let result = try JSONDecoder().decode(Result.self, from: data)
        guard result.id == item.id && result.status == "done" else { throw ConsoleError.unavailable }
    }

    func logout() async throws {
        defer { token = nil; account = nil; session.invalidateAndCancel() }
        _ = try await send("/api/auth/logout", body: [:])
    }
}
