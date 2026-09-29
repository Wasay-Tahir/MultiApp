using System.Text.Json;
using MultiBiteDesktop.Models;

namespace MultiBiteDesktop.Services;

public class AccountStore
{
    private readonly string _path = Path.Combine(FileSystem.AppDataDirectory, "accounts.json");

    public List<Account> Load()
    {
        if (!File.Exists(_path)) return new List<Account>();
        try
        {
            var json = File.ReadAllText(_path);
            return JsonSerializer.Deserialize<List<Account>>(json) ?? new List<Account>();
        }
        catch
        {
            return new List<Account>();
        }
    }

    public void Save(List<Account> accounts)
    {
        var json = JsonSerializer.Serialize(accounts, new JsonSerializerOptions { WriteIndented = true });
        File.WriteAllText(_path, json);
    }

    public Account Add(List<Account> accounts, string label)
    {
        var account = new Account { Label = string.IsNullOrWhiteSpace(label) ? $"Account {accounts.Count + 1}" : label.Trim() };
        accounts.Add(account);
        Save(accounts);
        return account;
    }

    public void Remove(List<Account> accounts, Account account)
    {
        accounts.Remove(account);
        Save(accounts);
    }
}
