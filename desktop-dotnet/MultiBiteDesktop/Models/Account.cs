namespace MultiBiteDesktop.Models;

public class Account
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string Label { get; set; } = string.Empty;

    // Identifies this account's isolated, persistent WKWebsiteDataStore
    // (cookies/localStorage for its WhatsApp Web session). Never reused across accounts.
    public string DataStoreId { get; set; } = Guid.NewGuid().ToString();

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
