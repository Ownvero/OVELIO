import SwiftUI

@main
struct OwnveroCrmApp: App {
    var body: some Scene {
        WindowGroup { WorkView() }
    }
}

@MainActor
private struct WorkView: View {
    @Environment(\.scenePhase) private var phase
    @State private var address = ""
    @State private var email = ""
    @State private var password = ""
    @State private var console: Console?
    @State private var account: Account?
    @State private var work: Work?
    @State private var selection: WorkItem?
    @State private var message = ""
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                if busy { ProgressView("Connecting…") }
                if !message.isEmpty { Text(message).foregroundStyle(.secondary) }
                if let console {
                    Section {
                        Text(console.origin).font(.footnote).foregroundStyle(.secondary)
                        HStack {
                            Button("Refresh", systemImage: "arrow.clockwise") { perform { try await reload(console) } }
                            Spacer()
                            Button("Sign out", role: .destructive) { signOut(console) }
                        }.buttonStyle(.borderless)
                    }
                    if let work {
                        Section(work.user.name) {
                            LabeledContent("Overdue", value: String(work.kpis.tasksOverdue))
                            LabeledContent("Due later today", value: String(work.kpis.tasksToday))
                            LabeledContent("Open deals", value: String(work.kpis.openDeals))
                            if let count = work.kpis.unreadThreads {
                                LabeledContent("Unread conversations", value: String(count))
                            }
                        }
                        tasks("Due through today · first 25", work.priorities)
                        tasks("Next seven days · first 8", work.upcoming)
                    }
                } else {
                    Section("Connect to your installation") {
                        TextField("https://workspace.example", text: $address)
                            .textContentType(.URL).keyboardType(.URL)
                        TextField("Email", text: $email)
                            .textContentType(.username).keyboardType(.emailAddress)
                        SecureField("Password", text: $password).textContentType(.password)
                    }.textInputAutocapitalization(.never).autocorrectionDisabled()
                    Section {
                        Button("Sign in") { signIn() }
                            .disabled(address.isEmpty || email.isEmpty || password.isEmpty)
                    } footer: {
                        Text("Check the address before signing in. Use your trusted Ownvero CRM HTTPS server and a local account.")
                    }
                }
            }
            .navigationTitle(console == nil ? "Ownvero CRM" : "My work")
            .disabled(busy)
            .alert("Complete task?", isPresented: Binding(get: { selection != nil }, set: { if !$0 { selection = nil } }), presenting: selection) { item in
                Button("Complete") {
                    if let console {
                        perform {
                            work = nil
                            try await console.complete(item)
                            try await reload(console)
                        }
                    }
                }
                Button("Cancel", role: .cancel) {}
            } message: { item in Text(item.title) }
        }
        .privacySensitive()
        .opacity(phase == .active ? 1 : 0)
        .onChange(of: phase) { _, state in
            if state == .background { password = ""; selection = nil; work = nil }
            if state == .active, let console { perform { try await reload(console) } }
        }
    }

    private func tasks(_ title: String, _ items: [WorkItem]) -> some View {
        Section(title) {
            if items.isEmpty { Text("No tasks due").foregroundStyle(.secondary) }
            ForEach(items) { item in
                VStack(alignment: .leading, spacing: 6) {
                    Text(item.title).font(.headline)
                    let context = [item.contactName, item.dealName].compactMap { $0 }.filter { !$0.isEmpty }
                    if !context.isEmpty { Text(context.joined(separator: " · ")).font(.subheadline) }
                    if let due = item.dueAt {
                        let formatter = ISO8601DateFormatter()
                        Text(dueLabel(due, formatter: formatter)).font(.footnote)
                    }
                    if item.overdue { Label("Overdue", systemImage: "clock").foregroundStyle(.red) }
                    if account?.canComplete == true {
                        Button("Mark complete") { selection = item }.buttonStyle(.bordered)
                    }
                }.padding(.vertical, 4)
            }
        }
    }

    private func dueLabel(_ raw: String, formatter: ISO8601DateFormatter) -> String {
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: raw)?.formatted(date: .abbreviated, time: .shortened) ?? raw
    }

    private func perform(_ block: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        busy = true
        message = ""
        Task {
            defer { busy = false }
            do { try await block() }
            catch {
                work = nil
                let failure = (error as? ConsoleError) ?? .unavailable
                if failure == .expired { console = nil; account = nil }
                message = failure.localizedDescription
            }
        }
    }

    private func reload(_ server: Console) async throws {
        work = nil
        work = try await server.work()
    }

    private func signIn() {
        let secret = password
        password = ""
        perform {
            let server = try Console(address: address)
            account = try await server.login(email: email.trimmingCharacters(in: .whitespacesAndNewlines), password: secret)
            console = server
            try await reload(server)
        }
    }

    private func signOut(_ server: Console) {
        perform {
            console = nil
            work = nil
            account = nil
            email = ""
            do { try await server.logout() }
            catch { message = "Signed out here. Server sign-out could not be confirmed." }
        }
    }
}
