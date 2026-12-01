package atlas

import (
	"crypto/tls"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"os"
	"strings"
	"time"
	"unicode/utf8"
)

func (api *API) contact(w http.ResponseWriter, r *http.Request) {
	if !api.checkOrigin(w, r) {
		return
	}
	address := strings.TrimSpace(os.Getenv("ATLAS_CONTACT_EMAIL"))
	password := os.Getenv("ATLAS_CONTACT_APP_PASSWORD")
	if api.BenchmarkMode || !contactAddress(address) || password == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"message": "The message form is unavailable. Please use the email link instead."})
		return
	}
	var input struct {
		Name    string `json:"name"`
		Email   string `json:"email"`
		Message string `json:"message"`
	}
	if !decode(w, r, &input) {
		return
	}
	input.Name = strings.TrimSpace(input.Name)
	input.Email = strings.TrimSpace(input.Email)
	input.Message = strings.TrimSpace(input.Message)
	if input.Name == "" || utf8.RuneCountInString(input.Name) > 100 ||
		!contactAddress(input.Email) || input.Message == "" || utf8.RuneCountInString(input.Message) > 1500 {
		fail(w, ErrInvalid)
		return
	}
	if !api.rate(w, r, requestIP(r), "contact_ip", 3) ||
		!api.rate(w, r, "contact_global", "contact", 12) {
		return
	}
	if err := sendContact(address, password, input.Email, input.Name, input.Message); err != nil {
		slog.WarnContext(r.Context(), "Contact email delivery failed", "request_id", w.Header().Get("X-Request-ID"))
		writeJSON(w, http.StatusBadGateway, map[string]string{"message": "Could not send your message. Please try again or use the email link."})
		return
	}
	slog.InfoContext(r.Context(), "Contact email delivered", "request_id", w.Header().Get("X-Request-ID"))
	w.WriteHeader(http.StatusNoContent)
}

func contactAddress(value string) bool {
	if len(value) > 254 || strings.ContainsAny(value, "\r\n") {
		return false
	}
	address, err := mail.ParseAddress(value)
	return err == nil && address.Address == value
}

func sendContact(address, password, reply, name, message string) error {
	const host = "smtp.gmail.com"
	conn, err := tls.DialWithDialer(&net.Dialer{Timeout: 6 * time.Second}, "tcp", host+":465",
		&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
	if err != nil {
		return err
	}
	defer conn.Close()
	if err := conn.SetDeadline(time.Now().Add(10 * time.Second)); err != nil {
		return err
	}
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return err
	}
	if err := client.Auth(smtp.PlainAuth("", address, password, host)); err != nil {
		return err
	}
	if err := client.Mail(address); err != nil {
		return err
	}
	if err := client.Rcpt(address); err != nil {
		return err
	}
	data, err := client.Data()
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintf(data, "From: %s\r\nTo: %s\r\nReply-To: %s\r\nSubject: Portfolio contact message\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nName: %s\r\nEmail: %s\r\n\r\n%s", address, address, reply, name, reply, message); err != nil {
		return err
	}
	return data.Close()
}
